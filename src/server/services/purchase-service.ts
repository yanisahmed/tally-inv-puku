import 'server-only';

import { PurchaseModel } from '@/server/db/models/purchase.model';
import { PaymentModel } from '@/server/db/models/payment.model';
import { ProductModel } from '@/server/db/models/product.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { withTransaction } from '@/server/db/client';
import { ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { calculatePurchaseTotals, splitPurchasePayment } from '@/lib/finance/transactions';
import { resolveStatusAfterReturn } from '@/lib/finance/rules';
import { buildDocumentNumber } from '@/lib/numbering';
import { nextDocumentSequence } from '@/server/services/numbering-service';
import { applyStockMovement } from '@/server/services/inventory-service';
import { postSupplierLedgerEntry } from '@/server/services/ledger-service';
import { recordAudit } from '@/server/services/audit-service';
import { queuePurchaseReceipt } from '@/server/services/whatsapp-notification-service';
import { queueSupplierActivityAfterPurchase } from '@/server/services/account-statement-service';
import { parseQuantity } from '@/lib/quantity';

/**
 * Purchase posting service.
 *
 * A purchase posts the purchase document, the inbound stock movements, the
 * recalculated moving average cost, the supplier payable and the cash paid
 * in one transaction.
 */

export interface PurchaseLineInput {
  productId: string;
  quantity: string;
  unitCostMinor: number;
  discountMinor: number;
}

export interface CreatePurchaseInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  supplierId: string;
  paymentMode: 'cash' | 'partial' | 'credit';
  paymentMethod?: string | null;
  paidMinor: number;
  notes?: string | null;
  lines: PurchaseLineInput[];
  idempotencyKey?: string | null;
  requestId?: string | null;
}

export interface CreatePurchaseResult {
  purchaseId: string;
  purchaseNumber: string;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  paidMinor: number;
  payableMinor: number;
  stock: Record<string, number>;
}

export async function createPurchase(input: CreatePurchaseInput): Promise<CreatePurchaseResult> {
  if (input.lines.length === 0) {
    throw new ValidationError('A purchase needs at least one product line.');
  }

  if (!input.supplierId) {
    throw new ValidationError('A supplier is required for every purchase.', [
      { field: 'supplierId', message: 'Select the supplier you bought from.' },
    ]);
  }

  // The supplier details are read up front so the receipt message can be
  // addressed to them.
  const supplier = await SupplierModel.findOne(
    { _id: input.supplierId, businessId: input.businessId },
    { _id: 1, name: 1, phone: 1, locale: 1 },
  ).lean<{ _id: unknown; name: string; phone: string; locale: 'en' | 'bn' | null } | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  const productIds = input.lines.map((line) => line.productId);
  const products = await ProductModel.find({
    _id: { $in: productIds },
    businessId: input.businessId,
  }).lean<
    Array<{
      _id: unknown;
      name: string;
      sku: string | null;
      unit: string;
      isArchived: boolean;
      purchaseCostMinor: number;
    }>
  >();

  const productById = new Map(products.map((product) => [String(product._id), product]));

  for (const line of input.lines) {
    const product = productById.get(line.productId);

    if (!product) {
      throw new NotFoundError('One of the selected products is unavailable.');
    }

    if (product.isArchived) {
      throw new ValidationError(`${product.name} is archived and cannot be purchased.`);
    }
  }

  const seen = new Set<string>();
  for (const line of input.lines) {
    if (seen.has(line.productId)) {
      throw new ValidationError('Each product can appear only once in a purchase.', [
        { field: 'lines', message: 'Combine repeated products into a single line.' },
      ]);
    }
    seen.add(line.productId);
  }

  const totals = calculatePurchaseTotals(
    input.lines.map((line) => ({
      quantity: line.quantity,
      unitPriceMinor: line.unitCostMinor,
      discountMinor: line.discountMinor,
    })),
  );

  const { paidMinor, receivableMinor: payableMinor } = splitPurchasePayment(
    totals.totalMinor,
    input.paidMinor,
  );

  if (input.paymentMode === 'cash' && payableMinor !== 0) {
    throw new ValidationError('A cash purchase must be paid in full.');
  }

  if (input.paymentMode === 'credit' && paidMinor !== 0) {
    throw new ValidationError('A credit purchase must not record any payment.');
  }

  return withTransaction(async (session) => {
    const sequence = await nextDocumentSequence(
      input.businessId,
      'purchase',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const purchaseNumber = buildDocumentNumber(
      'purchase',
      sequence,
      input.businessDate.toISOString().slice(0, 10),
    );

    const [purchase] = await PurchaseModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          purchaseNumber,
          status: 'posted',
          businessDate: input.businessDate,
          supplierId: input.supplierId,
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
              unitCostMinor: line.unitCostMinor,
              discountMinor: line.discountMinor,
              lineTotalMinor: totals.lines[index].lineTotalMinor,
            };
          }),
          subtotalMinor: totals.subtotalMinor,
          discountMinor: totals.discountMinor,
          totalMinor: totals.totalMinor,
          paidMinor,
          payableMinor,
          paymentMode: input.paymentMode,
          paymentMethod: input.paymentMethod ?? null,
          notes: input.notes ?? null,
          sourceType: 'purchase',
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const purchaseId = String(purchase._id);
    const stock: Record<string, number> = {};

    // Add the stock and recalculate the moving average cost.
    for (let index = 0; index < input.lines.length; index += 1) {
      const line = input.lines[index];
      const quantity = parseQuantity(line.quantity);

      const movement = await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'purchase',
          quantity,
          unitCostMinor: line.unitCostMinor,
          sourceType: 'purchase',
          sourceDocumentId: purchaseId,
          sourceLineId: `${purchaseId}:${index}`,
          businessDate: input.businessDate,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:line:${index}` : null,
        },
        session,
      );

      stock[line.productId] = movement.quantityAfter;
    }

    // Post the supplier payable.
    if (payableMinor > 0) {
      await postSupplierLedgerEntry(
        {
          businessId: input.businessId,
          supplierId: input.supplierId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'credit',
          amountMinor: payableMinor,
          entryType: 'purchase',
          sourceType: 'purchase',
          sourceDocumentId: purchaseId,
          notes: `Credit purchase ${purchaseNumber}`,
        },
        session,
      );
    }

    // Queue the receipt message inside the same transaction, so a message
    // is never sent for a purchase that did not happen.
    const balanceAfter = await SupplierModel.findById(input.supplierId)
      .session(session)
      .select('outstandingBalanceMinor')
      .lean<{ outstandingBalanceMinor: number } | null>();

    const businessName = await BusinessModel.findById(input.businessId)
      .session(session)
      .select('name')
      .lean<{ name: string } | null>();

    await queuePurchaseReceipt(
      {
        businessId: input.businessId,
        businessName: businessName?.name ?? 'Business',
        supplierId: input.supplierId,
        supplierName: supplier!.name,
        supplierPhone: supplier!.phone,
        supplierLocale: supplier!.locale ?? null,
        purchaseId,
        purchaseNumber,
        businessDate: input.businessDate,
        totalMinor: totals.totalMinor,
        paidMinor,
        outstandingMinor: balanceAfter?.outstandingBalanceMinor ?? 0,
      },
      session,
    );

    // When the merchant asked for every activity to be reported, the full
    // account statement follows the receipt.
    await queueSupplierActivityAfterPurchase(
      {
        businessId: input.businessId,
        supplierId: input.supplierId,
        supplierName: supplier!.name,
        supplierPhone: supplier!.phone,
        supplierLocale: supplier!.locale ?? null,
        businessName: businessName?.name ?? 'Business',
        businessDate: input.businessDate,
        balanceAfterMinor: balanceAfter?.outstandingBalanceMinor ?? 0,
      },
      session,
    );

    // Record the cash paid to the supplier.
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
            direction: 'outbound',
            counterpartyType: 'supplier',
            customerId: null,
            supplierId: input.supplierId,
            amountMinor: paidMinor,
            method: input.paymentMethod ?? 'cash',
            businessDate: input.businessDate,
            status: 'posted',
            sourceType: 'purchase_payment',
            sourceDocumentId: purchaseId,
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
        action: 'purchase.posted',
        entityType: 'purchase',
        entityId: purchaseId,
        after: { purchaseNumber, totalMinor: totals.totalMinor, paidMinor, payableMinor },
        requestId: input.requestId ?? null,
      },
      session,
    );

    return {
      purchaseId,
      purchaseNumber,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      totalMinor: totals.totalMinor,
      paidMinor,
      payableMinor,
      stock,
    };
  });
}

export interface CancelPurchaseInput {
  businessId: string;
  createdBy: string;
  purchaseId: string;
  businessDate: Date;
  reason: string;
  requestId?: string | null;
}

/**
 * Cancel a posted purchase, reversing the stock, the value and the payable.
 */
export async function cancelPurchase(
  input: CancelPurchaseInput,
): Promise<{ cancellationId: string; purchaseNumber: string }> {
  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to cancel a purchase.', [
      { field: 'reason', message: 'Tell us why this purchase is being cancelled.' },
    ]);
  }

  return withTransaction(async (session) => {
    const purchase = await PurchaseModel.findOne(
      { _id: input.purchaseId, businessId: input.businessId },
      null,
      { session },
    ).lean<{
      _id: unknown;
      purchaseNumber: string;
      status: string;
      supplierId: string;
      paidMinor: number;
      payableMinor: number;
      paymentMethod: string | null;
      lines: Array<{
        productId: string;
        productNameSnapshot: string;
        skuSnapshot: string | null;
        unitSnapshot: string;
        quantity: number;
        unitCostMinor: number;
        discountMinor: number;
        lineTotalMinor: number;
      }>;
    } | null>();

    if (!purchase) {
      throw new NotFoundError('Purchase not found in this business.');
    }

    if (purchase.status === 'cancelled') {
      throw new ConflictError('This purchase has already been cancelled.');
    }

    if (purchase.status === 'partially_returned') {
      throw new ConflictError('A partially returned purchase cannot be cancelled.');
    }

    const purchaseId = String(purchase._id);

    // Reverse the stock at the original purchase cost.
    for (let index = 0; index < purchase.lines.length; index += 1) {
      const line = purchase.lines[index];

      await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'purchase_cancellation',
          quantity: -line.quantity,
          unitCostMinor: line.unitCostMinor,
          sourceType: 'purchase_cancellation',
          sourceDocumentId: purchaseId,
          sourceLineId: `${purchaseId}:cancel:${index}`,
          reason: input.reason,
          businessDate: input.businessDate,
        },
        session,
      );
    }

    // Reverse the supplier payable.
    if (purchase.payableMinor > 0) {
      await postSupplierLedgerEntry(
        {
          businessId: input.businessId,
          supplierId: purchase.supplierId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'debit',
          amountMinor: purchase.payableMinor,
          entryType: 'reversal',
          sourceType: 'purchase_cancellation',
          sourceDocumentId: purchaseId,
          notes: `Cancelled purchase ${purchase.purchaseNumber}`,
        },
        session,
      );
    }

    // Reverse the cash paid.
    if (purchase.paidMinor > 0) {
      const payment = await PaymentModel.findOne(
        { businessId: input.businessId, sourceType: 'purchase_payment', sourceDocumentId: purchaseId },
        { _id: 1 },
        { session },
      ).lean<{ _id: unknown } | null>();

      if (payment) {
        await PaymentModel.updateOne(
          { _id: payment._id, businessId: input.businessId },
          { $set: { status: 'reversed', reason: input.reason } },
          { session },
        );
      }
    }

    const sequence = await nextDocumentSequence(
      input.businessId,
      'purchase',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [cancellation] = await PurchaseModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          purchaseNumber: buildDocumentNumber(
            'purchase',
            sequence,
            input.businessDate.toISOString().slice(0, 10),
          ),
          status: 'posted',
          businessDate: input.businessDate,
          supplierId: purchase.supplierId,
          lines: purchase.lines,
          subtotalMinor: 0,
          discountMinor: 0,
          totalMinor: 0,
          paidMinor: 0,
          payableMinor: 0,
          paymentMode: 'credit',
          paymentMethod: purchase.paymentMethod,
          notes: null,
          sourceType: 'purchase_cancellation',
          sourcePurchaseId: purchaseId,
          reversalOfPurchaseId: purchaseId,
          reason: input.reason,
        },
      ],
      { session },
    );

    await PurchaseModel.updateOne(
      { _id: purchase._id, businessId: input.businessId },
      { $set: { status: 'cancelled' } },
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'purchase.cancelled',
        entityType: 'purchase',
        entityId: purchaseId,
        before: { status: purchase.status },
        after: { status: 'cancelled' },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { cancellationId: String(cancellation._id), purchaseNumber: purchase.purchaseNumber };
  });
}

export interface ReturnPurchaseLineInput {
  purchaseLineId: string;
  quantity: string;
}

export interface ReturnPurchaseInput {
  businessId: string;
  createdBy: string;
  purchaseId: string;
  businessDate: Date;
  reason: string;
  lines: ReturnPurchaseLineInput[];
  idempotencyKey?: string | null;
  requestId?: string | null;
}

/**
 * Return purchased items to the supplier.
 *
 * Stock falls at the original purchase cost and the supplier payable is
 * reduced by the returned value.
 */
export async function returnPurchaseItems(
  input: ReturnPurchaseInput,
): Promise<{ returnId: string; returnNumber: string; totalReturnedMinor: number }> {
  if (input.lines.length === 0) {
    throw new ValidationError('Select at least one item to return.');
  }

  if (!input.reason || input.reason.trim().length === 0) {
    throw new ValidationError('A reason is required to return items.', [
      { field: 'reason', message: 'Tell us why these items are being returned.' },
    ]);
  }

  return withTransaction(async (session) => {
    const purchase = await PurchaseModel.findOne(
      { _id: input.purchaseId, businessId: input.businessId },
      null,
      { session },
    ).lean<{
      _id: unknown;
      purchaseNumber: string;
      status: string;
      supplierId: string;
      payableMinor: number;
      lines: Array<{
        productId: string;
        productNameSnapshot: string;
        skuSnapshot: string | null;
        unitSnapshot: string;
        quantity: number;
        returnedQuantity: number;
        unitCostMinor: number;
        discountMinor: number;
        lineTotalMinor: number;
      }>;
    } | null>();

    if (!purchase) {
      throw new NotFoundError('Purchase not found in this business.');
    }

    if (purchase.status === 'cancelled') {
      throw new ConflictError('A cancelled purchase cannot have items returned.');
    }

    const purchaseId = String(purchase._id);
    const returnLines: Array<{ index: number; quantity: number; returnedAmountMinor: number }> = [];

    for (const requested of input.lines) {
      const [linePurchaseId, lineIndex] = requested.purchaseLineId.split(':');

      if (
        linePurchaseId !== purchaseId ||
        lineIndex === undefined ||
        !/^\d+$/.test(lineIndex)
      ) {
        throw new ValidationError('One of the selected lines does not belong to this purchase.');
      }

      const index = Number(lineIndex);
      const line = purchase.lines[index];

      if (!line) {
        throw new ValidationError('One of the selected lines does not belong to this purchase.');
      }

      const quantity = parseQuantity(requested.quantity);
      const remaining = line.quantity - (line.returnedQuantity ?? 0);

      if (quantity > remaining) {
        throw new ValidationError(
          `Only ${remaining / 1000} ${line.unitSnapshot} of ${line.productNameSnapshot} can still be returned.`,
        );
      }

      const returnedAmountMinor = Math.round((line.lineTotalMinor * quantity) / line.quantity);
      returnLines.push({ index, quantity, returnedAmountMinor });
    }

    const totalReturnedMinor = returnLines.reduce((total, line) => total + line.returnedAmountMinor, 0);

    const sequence = await nextDocumentSequence(
      input.businessId,
      'purchase',
      input.businessDate.getUTCFullYear(),
      session,
    );

    const [returnDocument] = await PurchaseModel.create(
      [
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          purchaseNumber: buildDocumentNumber(
            'purchase',
            sequence,
            input.businessDate.toISOString().slice(0, 10),
          ),
          status: 'posted',
          businessDate: input.businessDate,
          supplierId: purchase.supplierId,
          lines: returnLines.map((returned) => {
            const line = purchase.lines[returned.index];
            return {
              productId: line.productId,
              productNameSnapshot: line.productNameSnapshot,
              skuSnapshot: line.skuSnapshot,
              unitSnapshot: line.unitSnapshot,
              quantity: returned.quantity,
              returnedQuantity: 0,
              unitCostMinor: line.unitCostMinor,
              discountMinor: 0,
              lineTotalMinor: returned.returnedAmountMinor,
            };
          }),
          subtotalMinor: totalReturnedMinor,
          discountMinor: 0,
          totalMinor: totalReturnedMinor,
          paidMinor: 0,
          payableMinor: 0,
          paymentMode: 'credit',
          paymentMethod: null,
          notes: input.reason,
          sourceType: 'purchase_return',
          sourcePurchaseId: purchaseId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey ?? null,
        },
      ],
      { session },
    );

    const returnId = String(returnDocument._id);

    for (const returned of returnLines) {
      const line = purchase.lines[returned.index];

      await applyStockMovement(
        {
          businessId: input.businessId,
          createdBy: input.createdBy,
          productId: line.productId,
          type: 'purchase_return',
          quantity: -returned.quantity,
          unitCostMinor: line.unitCostMinor,
          sourceType: 'purchase_return',
          sourceDocumentId: returnId,
          sourceLineId: `${returnId}:${returned.index}`,
          reason: input.reason,
          businessDate: input.businessDate,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:line:${returned.index}` : null,
        },
        session,
      );

      await PurchaseModel.updateOne(
        { _id: purchase._id, businessId: input.businessId, 'lines.index': returned.index },
        { $inc: { 'lines.$.returnedQuantity': returned.quantity } },
        { session },
      );
    }

    // Reduce the supplier payable by the returned value.
    if (purchase.payableMinor > 0 && totalReturnedMinor > 0) {
      const payableReduction = Math.min(totalReturnedMinor, purchase.payableMinor);

      if (payableReduction > 0) {
        await postSupplierLedgerEntry(
          {
            businessId: input.businessId,
            supplierId: purchase.supplierId,
            createdBy: input.createdBy,
            businessDate: input.businessDate,
            direction: 'debit',
            amountMinor: payableReduction,
            entryType: 'purchase',
            sourceType: 'purchase_return',
            sourceDocumentId: returnId,
            notes: `Returned items from ${purchase.purchaseNumber}`,
          },
          session,
        );
      }
    }

    const returnedByIndex = new Map(returnLines.map((entry) => [entry.index, entry.quantity]));
    const nextStatus = resolveStatusAfterReturn(purchase.status, purchase.lines, returnedByIndex);

    await PurchaseModel.updateOne(
      { _id: purchase._id, businessId: input.businessId },
      { $set: { status: nextStatus } },
      { session },
    );

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'purchase.returned',
        entityType: 'purchase',
        entityId: purchaseId,
        after: { returnId, totalReturnedMinor },
        reason: input.reason,
        requestId: input.requestId ?? null,
      },
      session,
    );

    return { returnId, returnNumber: returnDocument.purchaseNumber, totalReturnedMinor };
  });
}
