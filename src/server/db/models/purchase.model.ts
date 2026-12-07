import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const PURCHASE_STATUSES = ['posted', 'cancelled', 'partially_returned', 'returned'] as const;
export const PURCHASE_SOURCE_TYPES = ['purchase', 'purchase_return', 'purchase_cancellation'] as const;

const purchaseLineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, required: true },
    productNameSnapshot: { type: String, required: true },
    // The SKU is optional on the product, so the snapshot may be empty.
    skuSnapshot: { type: String, required: false, default: null },
    unitSnapshot: { type: String, required: true },

    quantity: { type: Number, required: true },
    returnedQuantity: { type: Number, required: true, default: 0 },

    unitCostMinor: { type: Number, required: true, min: 0 },
    discountMinor: { type: Number, required: true, default: 0, min: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

/**
 * Immutable posted purchase document.
 */
const purchaseSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },

    purchaseNumber: { type: String, required: true },

    status: { type: String, enum: PURCHASE_STATUSES, default: 'posted', index: true },
    businessDate: { type: Date, required: true },

    supplierId: { type: Schema.Types.ObjectId, required: true, index: true },

    lines: { type: [purchaseLineSchema], required: true },

    subtotalMinor: { type: Number, required: true, min: 0 },
    discountMinor: { type: Number, required: true, default: 0, min: 0 },
    totalMinor: { type: Number, required: true, min: 0 },

    paidMinor: { type: Number, required: true, default: 0, min: 0 },
    payableMinor: { type: Number, required: true, default: 0, min: 0 },

    paymentMode: { type: String, enum: ['cash', 'partial', 'credit'], required: true },
    paymentMethod: { type: String, default: null },

    notes: { type: String, default: null, trim: true, maxlength: 500 },

    sourceType: { type: String, enum: PURCHASE_SOURCE_TYPES, default: 'purchase', required: true },
    sourcePurchaseId: { type: Schema.Types.ObjectId, default: null, index: true },
    reversalOfPurchaseId: { type: Schema.Types.ObjectId, default: null },

    reason: { type: String, default: null, trim: true, maxlength: 200 },

    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'purchases' },
);

applyConnectionGuard(purchaseSchema);

purchaseSchema.index({ businessId: 1, purchaseNumber: 1 }, { unique: true });
purchaseSchema.index({ businessId: 1, businessDate: -1 });
purchaseSchema.index({ businessId: 1, supplierId: 1, businessDate: -1 });
purchaseSchema.index({ businessId: 1, sourcePurchaseId: 1 });
purchaseSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export type PurchaseDocument = InferSchemaType<typeof purchaseSchema>;

export const PurchaseModel = models.Purchase ?? model('Purchase', purchaseSchema);
