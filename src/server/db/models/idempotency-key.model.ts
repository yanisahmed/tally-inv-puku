import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Stores the outcome of a critical write so a repeated request with the same
 * key replays the original result instead of posting a second time.
 */
const idempotencyKeySchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    route: { type: String, required: true },
    key: { type: String, required: true },
    requestHash: { type: String, required: true },
    responseStatus: { type: Number, required: true },
    // A reserved key has no response yet, so the body stays null until the
    // request completes.
    responseBody: { type: Schema.Types.Mixed, default: null },
    lockedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'idempotencyKeys' },
);

applyConnectionGuard(idempotencyKeySchema);

// One record per business, route and key. This is the guard against double posting.
idempotencyKeySchema.index({ businessId: 1, route: 1, key: 1 }, { unique: true });
// Expired keys are removed automatically so the collection stays small.
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type IdempotencyKeyDocument = InferSchemaType<typeof idempotencyKeySchema>;

export const IdempotencyKeyModel =
  models.IdempotencyKey ?? model('IdempotencyKey', idempotencyKeySchema);
