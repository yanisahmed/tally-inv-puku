import 'server-only';

import { SaleModel } from '@/server/db/models/sale.model';
import { PaymentModel } from '@/server/db/models/payment.model';
import { ProductModel } from '@/server/db/models/product.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { withTransaction } from '@/server/db/client';
import { ApiError, ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { calculateSaleTotals, splitSalePayment } from '@/lib/finance/transactions';
import { resolveStatusAfterReturn } from '@/lib/finance/rules';
import { valueOfQuantity } from '@/lib/finance/cost';
import { buildDocumentNumber } from '@/lib/numbering';
import { nextDocumentSequence } from '@/server/services/numbering-service';
import { applyStockMovement } from '@/server/services/inventory-service';
import { postCustomerLedgerEntry } from '@/server/services/ledger-service';
import { recordAudit } from '@/server/services/audit-service';
import { queueSaleReceipt } from '@/server/services/whatsapp-notification-service';
import { queueCustomerActivityAfterSale } from '@/server/services/account-statement-service';
import { parseQuantity } from '@/lib/quantity';

/**
 * Sale posting service.
 *
 * A sale posts the sale document, its stock movements, the customer receivable
 * and the cash receipt in one transaction. Nothing is half-committed.
 */

export interface SaleLineInput {
  productId: string;
  quantity: string;
  unitPriceMinor: number;
  discountMinor: number;
}

export interface CreateSaleInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  customerId?: string | null;
  /**
   * The name of a walk-in customer.
   *
   * A named customer carries the name of the customer record, so this is only
   * used when the sale has no customer record.
   */
  customerName?: string | null;
  paymentMode: 'cash' | 'partial' | 'credit';
  paymentMethod?: string | null;
  paidMinor: number;
  notes?: string | null;
  lines: SaleLineInput[];
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface CreateSaleResult {
  saleId: string;
  saleNumber: string;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  paidMinor: number;
  receivableMinor: number;
  costTotalMinor: number;
  stock: Record<string, number>;
}

interface LoadedProduct {
  _id: unknown;
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  sellingPriceMinor: number;
  stockQuantity: number;
  inventoryValueMinor: number;
  averageCostMinor: number;
  version: number;
}

export async function createSale(input: CreateSaleInput): Promise<CreateSaleResult> {
  if (input.lines.length === 0) {
    throw new ValidationError('A sale needs at least one product line.');
  }

  const business = await BusinessModel.findById(input.businessId).lean<{
    settings: { allowSaleDiscounts: boolean; allowPartialPayments: boolean };
  } | null>();

  if (!business) {
    throw new NotFoundError('Business not found.');
  }

  if (input.paymentMode === 'partial' && !business.settings.allowPartialPayments) {
    throw new ValidationError('Partial payments are not enabled for this business.');
  }

  // A credit or partial sale must identify the customer who owes the money.
  if (input.paymentMode !== 'cash' && !input.customerId) {
    throw new ValidationError('A customer is required for a credit or partial sale.', [
      { field: 'customerId', message: 'Select the customer who will pay later.' },
    ]);
  }

  // The customer details are read up front so the receipt message can be
  // addressed to them.
  let customerForMessage: {
    id: string;
    name: string;
    phone: string;
    locale: 'en' | 'bn' | null;
  } | null = null;

  if (input.customerId) {
    const customer = await CustomerModel.findOne(
      { _id: input.customerId, businessId: input.businessId },
      { _id: 1, name: 1, phone: 1, locale: 1 },
    ).lean<{ _id: unknown; name: string; phone: string; locale: 'en' | 'bn' | null } | null>();

    if (!customer) {
      throw new NotFoundError('Customer not found in this business.');
    }

    // The customer details are read up front so the receipt message can be
    // addressed to them.
    customerForMessage = {
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      locale: customer.locale ?? null,
    };
  }

  // The name kept on the sale for display.
  //
  // A named customer takes the name of the customer record, so the receipt
  // reads correctly even if the record is renamed later. A walk-in sale has no
  // record, so the name typed on the sale is used instead.
  const customerNameSnapshot = customerForMessage
    ? customerForMessage.name
    : input.customerName?.trim() || null;

  const productIds = input.lines.map((line) => line.productId);
  const products = await ProductModel.find({
    _id: { $in: productIds },
    businessId: input.businessId,
    isArchived: false,
  }).lean<LoadedProduct[]>();

  const productById = new Map(products.map((product) => [String(product._id), product]));

  // Reject a line that references a product outside this business.
  for (const line of input.lines) {
    if (!productById.has(line.productId)) {
      throw new NotFoundError('One of the selected products is unavailable.');
    }
  }

  // Reject duplicate product lines so the totals stay unambiguous.
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (seen.has(line.productId)) {
      throw new ValidationError('Each product can appear only once in a sale.', [
        { field: 'lines', message: 'Combine repeated products into a single line.' },
      ]);
    }
    seen.add(line.productId);
  }

  const hasDiscount = input.lines.some((line) => line.discountMinor > 0);

  if (hasDiscount && !business.settings.allowSaleDiscounts) {
    throw new ValidationError('Discounts are not enabled for this business.');
  }

  const totals = calculateSaleTotals(
    input.lines.map((line) => ({
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      discountMinor: line.discountMinor,
    })),
  );

  const { paidMinor, receivableMinor } = splitSalePayment(totals.totalMinor, input.paidMinor);

  if (input.paymentMode === 'cash' && receivableMinor !== 0) {
    throw new ValidationError('A cash sale must be paid in full.');
  }

  if (input.paymentMode === 'credit' && paidMinor !== 0) {
    throw new ValidationError('A credit sale must not collect any payment.');
  }

  return withTransaction(async (session) => {
    const sequence = await nextDocumentSequence(
      input.businessId,
      'sale',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const saleNumber = buildDocumentNumber('sale', sequence, input.businessDate.toISOString().slice(0, 10));

    const [sale] = await SaleModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          saleNumber,
          status: 'posted',
          businessDate: input.businessDate,
          customerId: input.customerId ?? null,
          customerNameSnapshot,
          lines: input.lines.map((line, index) => {
            const product = productById.get(line.productId)!;
            const quantity = parseQuantity(line.quantity);

            return {
              productId: line.productId,
              productNameSnapshot: product.name,
              skuSnapshot: product.sku,
              unitSnapshot: product.unit,
              quantity,
              returnedQuantity: 0,
              unitPriceMinor: line.unitPriceMinor,
              discountMinor: line.discountMinor,
              lineTotalMinor: totals.lines[index].lineTotalMinor,
              // The cost is captured at posting time so a return or cancellation
              // can restore exactly the same inventory value.
              unitCostMinor: product.averageCostMinor,
              costTotalMinor: Math.round((product.averageCostMinor * quantity) / 1000),
            };
          }),
          subtotalMinor: totals.subtotalMinor,
          discountMinor: totals.discountMinor,
          totalMinor: totals.totalMinor,
          paidMinor,
          receivableMinor,
          paymentMode: input.paymentMode,
          paymentMethod: input.paymentMethod ?? null,
          costTotalMinor: 0,
          notes: input.notes ?? null,
          sourceType: 'sale',
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const saleId = sale._id.toString();
    const stock: Record<string, number> = {};
    let costTotalMinor = 0;

    // Post the stock movements and capture the actual cost of goods sold.
    for (let index = 0; index < input.lines.length; index += 1) {
      const line = input.lines[index];
      const product = productById.get(line.productId)!;
      const quantity = parseQuantity(line.quantity);

      const movement = await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'sale',
          quantity: -quantity,
          unitCostMinor: product.averageCostMinor,
          sourceType: 'sale',
          sourceDocumentId: saleId,
          sourceLineId: `${saleId}:${index}`,
          businessDate: input.businessDate,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:line:${index}` : null,
        },
        session,
      );

      stock[line.productId] = movement.quantityAfter;
      costTotalMinor += movement.cogsMinor ?? 0;
    }

    await SaleModel.updateOne(
      { _id: sale._id, businessId: input.businessId },
      { $set: { costTotalMinor } },
      { session },
    );

    // Post the customer receivable.
    if (input.customerId && receivableMinor > 0) {
      await postCustomerLedgerEntry(
        {
          businessId: input.businessId,
          customerId: input.customerId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'debit',
          amountMinor: receivableMinor,
          entryType: 'sale',
          sourceType: 'sale',
          sourceDocumentId: saleId,
          notes: `Credit sale ${saleNumber}`,
        },
        session,
      );
    }

    // Queue the receipt message inside the same transaction, so a message is
    // never sent for a sale that did not happen.
    if (customerForMessage) {
      const balanceAfter = await CustomerModel.findById(customerForMessage.id)
        .session(session)
        .select('outstandingBalanceMinor')
        .lean<{ outstandingBalanceMinor: number } | null>();

      const businessName = await BusinessModel.findById(input.businessId)
        .session(session)
        .select('name')
        .lean<{ name: string } | null>();

      await queueSaleReceipt(
        {
          businessId: input.businessId,
          businessName: businessName?.name ?? 'Business',
          customerId: customerForMessage.id,
          customerName: customerForMessage.name,
          customerPhone: customerForMessage.phone,
          customerLocale: customerForMessage.locale,
          saleId,
          saleNumber,
          businessDate: input.businessDate,
          totalMinor: totals.totalMinor,
          paidMinor,
          outstandingMinor: balanceAfter?.outstandingBalanceMinor ?? 0,
        },
        session,
      );

      // When the merchant asked for every activity to be reported, the full
      // account statement follows the receipt.
      await queueCustomerActivityAfterSale(
        {
          businessId: input.businessId,
          customerId: customerForMessage.id,
          customerName: customerForMessage.name,
          customerPhone: customerForMessage.phone,
          customerLocale: customerForMessage.locale,
          businessName: businessName?.name ?? 'Business',
          businessDate: input.businessDate,
          balanceAfterMinor: balanceAfter?.outstandingBalanceMinor ?? 0,
        },
        session,
      );    }

    // Record the cash collected as a separate payment document.
    if (paidMinor > 0) {
      const paymentSequence = await nextDocumentSequence(
        input.businessId,
        'payment',
        input.businessDate.getUTCFullYear(),
        session,
      );

      await PaymentModel.create(
        [
          {
            businessId: input.businessId,
            createdBy: input.createdBy,
            paymentNumber: buildDocumentNumber(
              'payment',
              paymentSequence,
              input.businessDate.toISOString().slice(0, 10),
            ),
            direction: 'inbound',
            counterpartyType: input.customerId ? 'customer' : 'customer',
            customerId: input.customerId ?? null,
            supplierId: null,
            amountMinor: paidMinor,
            method: input.paymentMethod ?? 'cash',
            businessDate: input.businessDate,
            status: 'posted',
            sourceType: 'sale_payment',
            sourceDocumentId: saleId,
            idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:payment` : null,
          },
        ],
        { session },
      );
    }

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'sale.posted',
        entityType: 'sale',
        entityId: saleId,
        after: { saleNumber, totalMinor: totals.totalMinor, paidMinor, receivableMinor },
        requestId: input.requestId ?? null,
      },
      session,
    );

    return {
      saleId,
      saleNumber,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      totalMinor: totals.totalMinor,
      paidMinor,
      receivableMinor,
      costTotalMinor,
      stock,
    };
  });
}

export interface CancelSaleInput {
  businessId: string;
  createdBy: string;
  saleId: string;
  businessDate: Date;
  reason: string;
  requestId?: string | null;
}

/**
 * Cancel a posted sale.
 *
 * The whole transaction is reversed: stock is restored at the original sale
 * cost, the receivable is credited back and the cash receipt is reversed.
 * The original sale remains visible with a cancelled status.
 */
export async function cancelSale(input: CancelSaleInput): Promise<{ cancellationId: string; saleNumber: string }> {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to cancel a sale.', [
      { field: 'reason', message: 'Tell us why this sale is being cancelled.' },
    ]);
  }

  return withTransaction(async (session) => {
    const sale = await SaleModel.findOne(
      { _id: input.saleId, businessId: input.businessId },
      null,
      { session },
    ).lean<{
      _id: unknown;
      saleNumber: string;
      status: string;
      customerId: string | null;
      customerNameSnapshot: string | null;
      paidMinor: number;
      receivableMinor: number;
      paymentMethod: string | null;
      lines: Array<{
        productId: string;
        productNameSnapshot: string;
        skuSnapshot: string | null;
        unitSnapshot: string;
        quantity: number;
        unitPriceMinor: number;
        discountMinor: number;
        lineTotalMinor: number;
        unitCostMinor: number;
        costTotalMinor: number;
      }>;
    } | null>();

    if (!sale) {
      throw new NotFoundError('Sale not found in this business.');
    }

    if (sale.status === 'cancelled') {
      throw new ConflictError('This sale has already been cancelled.');
    }

    if (sale.status === 'partially_returned') {
      throw new ConflictError('A partially returned sale cannot be cancelled. Cancel the returns instead.');
    }

    const saleId = String(sale._id);

    // Reverse the stock movements, restoring the original sale cost.
    for (let index = 0; index < sale.lines.length; index += 1) {
      const line = sale.lines[index];

      await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'sale_cancellation',
          quantity: line.quantity,
          unitCostMinor: line.unitCostMinor,
          sourceType: 'sale_cancellation',
          sourceDocumentId: saleId,
          sourceLineId: `${saleId}:cancel:${index}`,
          reason: input.reason,
          businessDate: input.businessDate,
        },
        session,
      );
    }

    // Reverse the receivable.
    if (sale.customerId && sale.receivableMinor > 0) {
      await postCustomerLedgerEntry(
        {
          businessId: input.businessId,
          customerId: sale.customerId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'credit',
          amountMinor: sale.receivableMinor,
          entryType: 'reversal',
          sourceType: 'sale_cancellation',
          sourceDocumentId: saleId,
          notes: `Cancelled sale ${sale.saleNumber}`,
        },
        session,
      );
    }

    // Reverse the cash receipt.
    if (sale.paidMinor > 0) {
      const payment = await PaymentModel.findOne(
        { businessId: input.businessId, sourceType: 'sale_payment', sourceDocumentId: saleId },
        { _id: 1, paymentNumber: 1 },
        { session },
      ).lean<{ _id: unknown; paymentNumber: string } | null>();

      if (payment) {
        await PaymentModel.updateOne(
          { _id: payment._id, businessId: input.businessId },
          {
            $set: {
              status: 'reversed',
              reason: input.reason,
              reversalOfPaymentId: payment._id,
            },
          },
          { session },
        );
      }
    }

    const sequence = await nextDocumentSequence(
      input.businessId,
      'sale',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [cancellation] = await SaleModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          saleNumber: buildDocumentNumber('sale', sequence, input.businessDate.toISOString().slice(0, 10)),
          status: 'posted',
          businessDate: input.businessDate,
          customerId: sale.customerId,
          customerNameSnapshot: sale.customerNameSnapshot,
          lines: sale.lines,
          subtotalMinor: 0,
          discountMinor: 0,
          totalMinor: 0,
          paidMinor: 0,
          receivableMinor: 0,
          paymentMode: 'credit',
          paymentMethod: sale.paymentMethod,
          costTotalMinor: 0,
          notes: null,
          sourceType: 'sale_cancellation',
          sourceSaleId: saleId,
          reversalOfSaleId: saleId,
          reason: input.reason,
        },
      ],
      { session },
    );

    await SaleModel.updateOne(
      { _id: sale._id, businessId: input.businessId },
      { $set: { status: 'cancelled' } },
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'sale.cancelled',
        entityType: 'sale',
        entityId: saleId,
        before: { status: sale.status },
        after: { status: 'cancelled' },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { cancellationId: String(cancellation._id), saleNumber: sale.saleNumber };
  });
}

export interface ReturnSaleLineInput {
  saleLineId: string;
  quantity: string;
}

export interface ReturnSaleInput {
  businessId: string;
  createdBy: string;
  saleId: string;
  businessDate: Date;
  reason: string;
  lines: ReturnSaleLineInput[];
  idempotencyKey?: string | null;
  requestId?: string | null;
}

/**
 * Return sold items.
 *
 * A return is a new reversing transaction, not a deletion. Stock is restored
 * at the original sold cost, revenue falls by the returned amount and the
 * receivable is reduced when the original sale was on credit.
 */
export async function returnSaleItems(input: ReturnSaleInput): Promise<{
  returnId: string;
  returnNumber: string;
  totalReturnedMinor: number;
}> {
  if (input.lines.length === 0) {
    throw new ValidationError('Select at least one item to return.');
  }

  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to return items.', [
      { field: 'reason', message: 'Tell us why these items are being returned.' },
    ]);
  }

  return withTransaction(async (session) => {
    const sale = await SaleModel.findOne(
      { _id: input.saleId, businessId: input.businessId },
      null,
      { session },
    ).lean<{
      _id: unknown;
      saleNumber: string;
      status: string;
      customerId: string | null;
      customerNameSnapshot: string | null;
      receivableMinor: number;
      lines: Array<{
        productId: string;
        productNameSnapshot: string;
        skuSnapshot: string | null;
        unitSnapshot: string;
        quantity: number;
        returnedQuantity: number;
        unitPriceMinor: number;
        discountMinor: number;
        lineTotalMinor: number;
        unitCostMinor: number;
        costTotalMinor: number;
      }>;
    } | null>();

    if (!sale) {
      throw new NotFoundError('Sale not found in this business.');
    }

    if (sale.status === 'cancelled') {
      throw new ConflictError('A cancelled sale cannot have items returned.');
    }

    const saleId = String(sale._id);
    const returnLines: Array<{ index: number; quantity: number; returnedAmountMinor: number }> = [];
    for (const requested of input.lines) {
      const [lineSaleId, lineIndex] = requested.saleLineId.split(':');

      if (lineSaleId !== saleId || lineIndex === undefined || !/^\d+$/.test(lineIndex)) {
        throw new ValidationError('One of the selected lines does not belong to this sale.');
      }

      const index = Number(lineIndex);
      const line = sale.lines[index];

      if (!line) {
        throw new ValidationError('One of the selected lines does not belong to this sale.');
      }

      const quantity = parseQuantity(requested.quantity);
      const alreadyReturned = line.returnedQuantity ?? 0;
      const remaining = line.quantity - alreadyReturned;

      if (quantity > remaining) {
        throw new ValidationError(
          `Only ${remaining / 1000} ${line.unitSnapshot} of ${line.productNameSnapshot} can still be returned.`,
        );
      }

      // The returned amount is proportional to the line total.
      const returnedAmountMinor = Math.round((line.lineTotalMinor * quantity) / line.quantity);

      returnLines.push({ index, quantity, returnedAmountMinor });
    }

    const totalReturnedMinor = returnLines.reduce((total, line) => total + line.returnedAmountMinor, 0);
    const restoredCostMinor = returnLines.reduce(
      (total, returned) => total + valueOfQuantity(returned.quantity, sale.lines[returned.index].unitCostMinor),
      0,
    );

    const sequence = await nextDocumentSequence(
      input.businessId,
      'sale',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [returnDocument] = await SaleModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          saleNumber: buildDocumentNumber('sale', sequence, input.businessDate.toISOString().slice(0, 10)),
          status: 'posted',
          businessDate: input.businessDate,
          customerId: sale.customerId,
          customerNameSnapshot: sale.customerNameSnapshot,
          lines: returnLines.map((returned) => {
            const line = sale.lines[returned.index];
            return {
              productId: line.productId,
              productNameSnapshot: line.productNameSnapshot,
              skuSnapshot: line.skuSnapshot,
              unitSnapshot: line.unitSnapshot,
              quantity: returned.quantity,
              returnedQuantity: 0,
              unitPriceMinor: line.unitPriceMinor,
              discountMinor: 0,
              lineTotalMinor: returned.returnedAmountMinor,
              unitCostMinor: line.unitCostMinor,
              costTotalMinor: valueOfQuantity(returned.quantity, line.unitCostMinor),
            };
          }),
          subtotalMinor: totalReturnedMinor,
          discountMinor: 0,
          totalMinor: totalReturnedMinor,
          paidMinor: 0,
          receivableMinor: 0,
          paymentMode: 'credit',
          paymentMethod: null,
          costTotalMinor: restoredCostMinor,
          notes: input.reason,
          sourceType: 'sales_return',
          sourceSaleId: saleId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const returnId = String(returnDocument._id);

    // Restore the stock at the original sold cost.
    for (const returned of returnLines) {
      const line = sale.lines[returned.index];

      await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'sales_return',
          quantity: returned.quantity,
          unitCostMinor: line.unitCostMinor,
          sourceType: 'sales_return',
          sourceDocumentId: returnId,
          sourceLineId: `${returnId}:${returned.index}`,
          reason: input.reason,
          businessDate: input.businessDate,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:line:${returned.index}` : null,
        },
        session,
      );

      await SaleModel.updateOne(
        { _id: sale._id, businessId: input.businessId, 'lines.index': returned.index },
        { $inc: { 'lines.$.returnedQuantity': returned.quantity } },
        { session },
      );
    }

    // Reduce the receivable when the original sale was on credit.
    if (sale.customerId && sale.receivableMinor > 0 && totalReturnedMinor > 0) {
      const receivableReduction = Math.min(totalReturnedMinor, sale.receivableMinor);

      if (receivableReduction > 0) {
        await postCustomerLedgerEntry(
          {
            businessId: input.businessId,
            customerId: sale.customerId,
            createdBy: input.createdBy,
            businessDate: input.businessDate,
            direction: 'credit',
            amountMinor: receivableReduction,
            entryType: 'sale_return',
            sourceType: 'sales_return',
            sourceDocumentId: returnId,
            notes: `Returned items from ${sale.saleNumber}`,
          },
          session,
        );
      }
    }

    // A fully returned sale reaches a terminal state; a partial return keeps
    // the original visible as partially returned.
    const returnedByIndex = new Map(returnLines.map((entry) => [entry.index, entry.quantity]));
    const nextStatus = resolveStatusAfterReturn(sale.status, sale.lines, returnedByIndex);

    await SaleModel.updateOne(
      { _id: sale._id, businessId: input.businessId },
      { $set: { status: nextStatus } },
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'sale.returned',
        entityType: 'sale',
        entityId: saleId,
        after: { returnId, totalReturnedMinor },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return {
      returnId,
      returnNumber: returnDocument.saleNumber,
      totalReturnedMinor,
    };
  });
}

/** Guard used by callers that need a domain error rather than a generic one. */
export function assertSaleFound<T>(sale: T | null): asserts sale is T {
  if (!sale) {
    throw new ApiError('NOT_FOUND', 'Sale not found in this business.', 404);
  }
}
