import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const SALE_STATUSES = ['posted', 'cancelled', 'partially_returned', 'returned'] as const;
export const SALE_SOURCE_TYPES = ['sale', 'sales_return', 'sale_cancellation'] as const;

/**
 * A posted sale line.
 *
 * Product name, SKU, unit, price and cost are snapshotted so the document
 * stays meaningful after the product master changes.
 */
const saleLineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, required: true },
    productNameSnapshot: { type: String, required: true },
    // The SKU is optional on the product, so the snapshot may be empty.
    skuSnapshot: { type: String, required: false, default: null },
    unitSnapshot: { type: String, required: true },

    // Scaled by 1000.
    quantity: { type: Number, required: true },
    returnedQuantity: { type: Number, required: true, default: 0 },

    unitPriceMinor: { type: Number, required: true, min: 0 },
    discountMinor: { type: Number, required: true, default: 0, min: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },

    // Cost captured at posting time, used to restore inventory on a return.
    unitCostMinor: { type: Number, required: true, min: 0 },
    costTotalMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/**
 * Immutable posted sale document. Corrections create a linked reversing
 * document rather than editing or deleting the original.
 */
const saleSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },

    saleNumber: { type: String, required: true },

    status: { type: String, enum: SALE_STATUSES, default: 'posted', index: true },
    businessDate: { type: Date, required: true },

    customerId: { type: Schema.Types.ObjectId, default: null, index: true },

    // The name of the customer at the time of the sale.
    //
    // A named customer is snapshotted so the receipt still reads correctly if
    // the customer record is renamed later. A walk-in sale has no customer
    // record, so the name typed on the sale is kept here instead.
    customerNameSnapshot: { type: String, default: null, trim: true, maxlength: 160 },

    lines: { type: [saleLineSchema], required: true },

    subtotalMinor: { type: Number, required: true, min: 0 },
    discountMinor: { type: Number, required: true, default: 0, min: 0 },
    totalMinor: { type: Number, required: true, min: 0 },

    paidMinor: { type: Number, required: true, default: 0, min: 0 },
    receivableMinor: { type: Number, required: true, default: 0, min: 0 },

    paymentMode: { type: String, enum: ['cash', 'partial', 'credit'], required: true },
    paymentMethod: { type: String, default: null },

    // Cost of goods sold captured at posting time.
    costTotalMinor: { type: Number, required: true, default: 0, min: 0 },

    notes: { type: String, default: null, trim: true, maxlength: 500 },

    sourceType: { type: String, enum: SALE_SOURCE_TYPES, default: 'sale', required: true },
    sourceSaleId: { type: Schema.Types.ObjectId, default: null, index: true },
    reversalOfSaleId: { type: Schema.Types.ObjectId, default: null },

    reason: { type: String, default: null, trim: true, maxlength: 200 },

    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'sales' },
);

applyConnectionGuard(saleSchema);

saleSchema.index({ businessId: 1, saleNumber: 1 }, { unique: true });
saleSchema.index({ businessId: 1, businessDate: -1 });
saleSchema.index({ businessId: 1, customerId: 1, businessDate: -1 });
saleSchema.index({ businessId: 1, sourceSaleId: 1 });
saleSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export type SaleDocument = InferSchemaType<typeof saleSchema>;

export const SaleModel = models.Sale ?? model('Sale', saleSchema);
