import 'server-only';

import { PaymentModel } from '@/server/db/models/payment.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { withTransaction } from '@/server/db/client';
import {
  ConflictError,
  InsufficientBalanceError,
  NotFoundError,
  ValidationError,
} from '@/server/errors';
import { buildPaymentNumber } from '@/lib/numbering';
import { nextDocumentSequence } from '@/server/services/numbering-service';
import { postCustomerLedgerEntry, postSupplierLedgerEntry } from '@/server/services/ledger-service';
import { queuePaymentReceipt } from '@/server/services/whatsapp-notification-service';
import {
  queueCustomerActivityAfterPayment,
  queueSupplierActivityAfterPayment,
} from '@/server/services/account-statement-service';
import { recordAudit } from '@/server/services/audit-service';

/**
 * Payment service.
 *
 * A payment is always a separate source document from the sale or purchase it
 * settles. It posts the money movement and the matching ledger entry in one
 * transaction, so the balance changes exactly once.
 */

export interface CreatePaymentInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  counterpartyType: 'customer' | 'supplier';
  customerId?: string | null;
  supplierId?: string | null;
  amountMinor: number;
  method: string;
  reference?: string | null;
  notes?: string | null;
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface CreatePaymentResult {
  paymentId: string;
  paymentNumber: string;
  amountMinor: number;
  balanceAfterMinor: number;
}

export async function createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
  if (input.amountMinor <= 0) {
    throw new ValidationError('The payment amount must be greater than zero.', [
      { field: 'amountMinor', message: 'Enter an amount greater than zero.' },
    ]);
  }

  if (input.counterpartyType === 'customer' && !input.customerId) {
    throw new ValidationError('Select the customer who made this payment.', [
      { field: 'customerId', message: 'Select a customer.' },
    ]);
  }

  if (input.counterpartyType === 'supplier' && !input.supplierId) {
    throw new ValidationError('Select the supplier who received this payment.', [
      { field: 'supplierId', message: 'Select a supplier.' },
    ]);
  }

  return withTransaction(async (session) => {
    let balanceAfterMinor = 0;

    const business = await BusinessModel.findById(input.businessId)
      .session(session)
      .select('name')
      .lean<{ name: string } | null>();

    if (input.counterpartyType === 'customer') {
      const customer = await CustomerModel.findOne(
        { _id: input.customerId, businessId: input.businessId },
        { name: 1, phone: 1, locale: 1, outstandingBalanceMinor: 1 },
        { session },
      ).lean<{
        _id: unknown;
        name: string;
        phone: string;
        locale: 'en' | 'bn' | null;
        outstandingBalanceMinor: number;
      } | null>();

      if (!customer) {
        throw new NotFoundError('Customer not found in this business.');
      }

      // A payment cannot exceed the outstanding balance in P0.
      if (input.amountMinor > customer.outstandingBalanceMinor) {
        throw new InsufficientBalanceError(
          customer.name,
          input.amountMinor,
          customer.outstandingBalanceMinor,
        );
      }

      const sequence = await nextDocumentSequence(
        input.businessId,
        'payment',
        input.businessDate.getUTCFullYear(),
        session,
      );

      const paymentNumber = buildPaymentNumber(
        'inbound',
        sequence,
        input.businessDate.toISOString().slice(0, 10),
      );

      const [payment] = await PaymentModel.create(
        [
          {
            businessId: input.businessId,
            createdBy: input.createdBy,
            paymentNumber,
            direction: 'inbound',
            counterpartyType: 'customer',
            customerId: input.customerId,
            supplierId: null,
            amountMinor: input.amountMinor,
            method: input.method,
            businessDate: input.businessDate,
            reference: input.reference ?? null,
            notes: input.notes ?? null,
            status: 'posted',
            sourceType: 'customer_payment',
            idempotencyKey: input.idempotencyKey ?? null,
          },
        ],
        { session },
      );

      const paymentId = String(payment._id);

      const posting = await postCustomerLedgerEntry(
        {
          businessId: input.businessId,
          customerId: input.customerId!,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'credit',
          amountMinor: input.amountMinor,
          entryType: 'payment',
          sourceType: 'customer_payment',
          sourceDocumentId: paymentId,
          notes: input.notes ?? `Payment received ${paymentNumber}`,
        },
        session,
      );

      balanceAfterMinor = posting.balanceAfterMinor;

      // Queue the message inside the same transaction, so a payment that is
      // never posted never produces a message.
      if (customer) {
        await queuePaymentReceipt(
          {
            businessId: input.businessId,
            businessName: business?.name ?? 'Business',
            counterpartyType: 'customer',
            counterpartyId: String(customer._id),
            counterpartyName: customer.name,
            counterpartyPhone: customer.phone,
            counterpartyLocale: customer.locale ?? null,
            paymentId,
            paymentNumber,
            businessDate: input.businessDate,
            amountMinor: input.amountMinor,
            balanceMinor: customer.outstandingBalanceMinor,
            received: true,
          },
          session,
        );

        // When the merchant asked for every activity to be reported, the full
        // account statement follows the receipt.
        await queueCustomerActivityAfterPayment(
          {
            businessId: input.businessId,
            customerId: String(customer._id),
            customerName: customer.name,
            customerPhone: customer.phone,
            customerLocale: customer.locale ?? null,
            businessName: business?.name ?? 'Business',
            businessDate: input.businessDate,
            balanceAfterMinor,
          },
          session,
        );
      }

      await recordAudit(
        {
          businessId: input.businessId,
          actorUserId: input.createdBy,
          action: 'payment.received',
          entityType: 'payment',
          entityId: paymentId,
          after: { paymentNumber, amountMinor: input.amountMinor, balanceAfterMinor },
          requestId: input.requestId ?? null,
        },
        session,
      );

      return { paymentId, paymentNumber, amountMinor: input.amountMinor, balanceAfterMinor };
    }

    const supplier = await SupplierModel.findOne(
      { _id: input.supplierId, businessId: input.businessId },
      { name: 1, phone: 1, locale: 1, outstandingBalanceMinor: 1 },
      { session },
    ).lean<{
      _id: unknown;
      name: string;
      phone: string;
      locale: 'en' | 'bn' | null;
      outstandingBalanceMinor: number;
    } | null>();

    if (!supplier) {
      throw new NotFoundError('Supplier not found in this business.');
    }

    if (input.amountMinor > supplier.outstandingBalanceMinor) {
      throw new InsufficientBalanceError(
        supplier.name,
        input.amountMinor,
        supplier.outstandingBalanceMinor,
      );
    }

    const sequence = await nextDocumentSequence(
      input.businessId,
      'payment',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const paymentNumber = buildPaymentNumber(
      'outbound',
      sequence,
      input.businessDate.toISOString().slice(0, 10),
    );

    const [payment] = await PaymentModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          paymentNumber,
          direction: 'outbound',
          counterpartyType: 'supplier',
          customerId: null,
          supplierId: input.supplierId,
          amountMinor: input.amountMinor,
          method: input.method,
          businessDate: input.businessDate,
          reference: input.reference ?? null,
          notes: input.notes ?? null,
          status: 'posted',
          sourceType: 'supplier_payment',
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const paymentId = String(payment._id);

    const posting = await postSupplierLedgerEntry(
      {
        businessId: input.businessId,
        supplierId: input.supplierId!,
        createdBy: input.createdBy,
        businessDate: input.businessDate,
        direction: 'debit',
        amountMinor: input.amountMinor,
        entryType: 'payment',
        sourceType: 'supplier_payment',
        sourceDocumentId: paymentId,
        notes: input.notes ?? `Payment made ${paymentNumber}`,
      },
      session,
    );

    balanceAfterMinor = posting.balanceAfterMinor;

    // Queue the message inside the same transaction, so a payment that is
    // never posted never produces a message.
    if (supplier) {
      await queuePaymentReceipt(
        {
          businessId: input.businessId,
          businessName: business?.name ?? 'Business',
          counterpartyType: 'supplier',
          counterpartyId: String(supplier._id),
          counterpartyName: supplier.name,
          counterpartyPhone: supplier.phone,
          counterpartyLocale: supplier.locale ?? null,
          paymentId,
          paymentNumber,
          businessDate: input.businessDate,
          amountMinor: input.amountMinor,
          balanceMinor: supplier.outstandingBalanceMinor,
          received: false,
        },
        session,
      );

      // When the merchant asked for every activity to be reported, the full
      // account statement follows the receipt.
      await queueSupplierActivityAfterPayment(
        {
          businessId: input.businessId,
          supplierId: String(supplier._id),
          supplierName: supplier.name,
          supplierPhone: supplier.phone,
          supplierLocale: supplier.locale ?? null,
          businessName: business?.name ?? 'Business',
          businessDate: input.businessDate,
          balanceAfterMinor,
        },
        session,
      );
    }

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'payment.made',
        entityType: 'payment',
        entityId: paymentId,
        after: { paymentNumber, amountMinor: input.amountMinor, balanceAfterMinor },
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { paymentId, paymentNumber, amountMinor: input.amountMinor, balanceAfterMinor };
  });
}

export interface ReversePaymentInput {
  businessId: string;
  createdBy: string;
  paymentId: string;
  businessDate: Date;
  reason: string;
  requestId?: string | null;
}

/**
 * Reverse a posted payment.
 *
 * The original payment is preserved and marked reversed; a compensating
 * ledger entry restores the balance.
 */
export async function reversePayment(
  input: ReversePaymentInput,
): Promise<{ reversalId: string; paymentNumber: string }> {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to reverse a payment.', [
      { field: 'reason', message: 'Tell us why this payment is being reversed.' },
    ]);
  }

  return withTransaction(async (session) => {
    const payment = await PaymentModel.findOne(
      { _id: input.paymentId, businessId: input.businessId },
      null,
      { session },
    ).lean<{
      _id: unknown;
      paymentNumber: string;
      status: string;
      direction: string;
      counterpartyType: string;
      customerId: string | null;
      supplierId: string | null;
      amountMinor: number;
      method: string;
    } | null>();

    if (!payment) {
      throw new NotFoundError('Payment not found in this business.');
    }

    if (payment.status === 'reversed') {
      throw new ConflictError('This payment has already been reversed.');
    }

    const paymentId = String(payment._id);

    if (payment.counterpartyType === 'customer' && payment.customerId) {
      await postCustomerLedgerEntry(
        {
          businessId: input.businessId,
          customerId: payment.customerId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'debit',
          amountMinor: payment.amountMinor,
          entryType: 'reversal',
          sourceType: 'reversal',
          sourceDocumentId: paymentId,
          notes: `Reversed payment ${payment.paymentNumber}: ${input.reason}`,
        },
        session,
      );
    }

    if (payment.counterpartyType === 'supplier' && payment.supplierId) {
      await postSupplierLedgerEntry(
        {
          businessId: input.businessId,
          supplierId: payment.supplierId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'credit',
          amountMinor: payment.amountMinor,
          entryType: 'reversal',
          sourceType: 'reversal',
          sourceDocumentId: paymentId,
          notes: `Reversed payment ${payment.paymentNumber}: ${input.reason}`,
        },
        session,
      );
    }

    await PaymentModel.updateOne(
      { _id: payment._id, businessId: input.businessId },
      { $set: { status: 'reversed', reason: input.reason } },
      { session },
    );

    const sequence = await nextDocumentSequence(
      input.businessId,
      'payment',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [reversal] = await PaymentModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          paymentNumber: buildPaymentNumber(
            payment.direction === 'inbound' ? 'outbound' : 'inbound',
            sequence,
            input.businessDate.toISOString().slice(0, 10),
          ),
          direction: payment.direction === 'inbound' ? 'outbound' : 'inbound',
          counterpartyType: payment.counterpartyType,
          customerId: payment.customerId,
          supplierId: payment.supplierId,
          amountMinor: payment.amountMinor,
          method: payment.method,
          businessDate: input.businessDate,
          status: 'posted',
          sourceType: 'reversal',
          sourceDocumentId: paymentId,
          reversalOfPaymentId: paymentId,
          reason: input.reason,
        },
      ],
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'payment.reversed',
        entityType: 'payment',
        entityId: paymentId,
        before: { status: 'posted' },
        after: { status: 'reversed' },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { reversalId: String(reversal._id), paymentNumber: payment.paymentNumber };
  });
}
