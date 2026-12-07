import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Server-side revocable sessions. Only a SHA-256 hash of the opaque token is
 * stored; the raw token exists solely in the HTTP-only cookie.
 */
const sessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, default: null },
    ipHash: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'sessions' },
);

applyConnectionGuard(sessionSchema);

// Expired sessions are removed automatically.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, expiresAt: 1 });

export type SessionDocument = InferSchemaType<typeof sessionSchema>;

export const SessionModel = models.Session ?? model('Session', sessionSchema);
