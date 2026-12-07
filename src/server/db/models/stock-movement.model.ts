import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const STOCK_MOVEMENT_TYPES = [
  'opening',
  'purchase',
  'sale',
  'purchase_return',
  'sales_return',
  'adjustment_in',
  'adjustment_out',
  'sale_cancellation',
  'purchase_cancellation',
] as const;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

/**
 * Authoritative, immutable stock ledger.
 *
 * Every stock change writes one movement record. Movements are never edited
 * or deleted; a correction writes a compensating movement instead.
 */
const stockMovementSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    productId: { type: Schema.Types.ObjectId, required: true, index: true },

    type: { type: String, enum: STOCK_MOVEMENT_TYPES, required: true },

    // Signed quantity, scaled by 1000. Negative means stock left.
    quantity: { type: Number, required: true },
    quantityBefore: { type: Number, required: true },
    quantityAfter: { type: Number, required: true },

    // Unit cost in BDT poisha applied by this movement.
    unitCostMinor: { type: Number, required: true, default: 0 },
    valueInMinor: { type: Number, required: true, default: 0 },
    valueOutMinor: { type: Number, required: true, default: 0 },

    costBeforeMinor: { type: Number, required: true, default: 0 },
    costAfterMinor: { type: Number, required: true, default: 0 },

    sourceType: { type: String, required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, required: true },
    sourceLineId: { type: String, default: null },

    // Required for manual adjustments.
    reason: { type: String, default: null, trim: true, maxlength: 200 },

    businessDate: { type: Date, required: true },
    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'stockMovements' },
);

applyConnectionGuard(stockMovementSchema);

stockMovementSchema.index({ businessId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, sourceType: 1, sourceDocumentId: 1 });
// One posting per source line prevents a duplicated transaction from
// applying the same stock change twice.
stockMovementSchema.index(
  { businessId: 1, sourceType: 1, sourceDocumentId: 1, sourceLineId: 1 },
  { unique: true, partialFilterExpression: { sourceLineId: { $type: 'string' } } },
);
// Adjustments use the idempotency key as their unique guard.
stockMovementSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      sourceType: 'adjustment',
      idempotencyKey: { $type: 'string' },
    },
  },
);

export type StockMovementDocument = InferSchemaType<typeof stockMovementSchema>;

export const StockMovementModel =
  models.StockMovement ?? model('StockMovement', stockMovementSchema);
