import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Atomic counters used to generate human-readable document numbers such as
 * `INV-2025-000042`. Incrementing inside the write transaction guarantees that
 * concurrent requests never receive the same number.
 */
const documentCounterSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    scope: { type: String, required: true },
    year: { type: Number, required: true },
    sequence: { type: Number, required: true, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'documentCounters' },
);

applyConnectionGuard(documentCounterSchema);

documentCounterSchema.index({ businessId: 1, scope: 1, year: 1 }, { unique: true });

export type DocumentCounterDocument = InferSchemaType<typeof documentCounterSchema>;

export const DocumentCounterModel =
  models.DocumentCounter ?? model('DocumentCounter', documentCounterSchema);
