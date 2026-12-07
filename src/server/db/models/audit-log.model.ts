import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Audit trail for important actions and corrections.
 *
 * Only summarised before/after values are stored. Passwords, session tokens
 * and reset tokens are never written here.
 */
const auditLogSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    actorUserId: { type: Schema.Types.ObjectId, default: null },

    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, default: null },

    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },

    reason: { type: String, default: null, trim: true, maxlength: 200 },
    requestId: { type: String, default: null },
    ipHash: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'auditLogs' },
);

applyConnectionGuard(auditLogSchema);

auditLogSchema.index({ businessId: 1, entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ businessId: 1, actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ requestId: 1 });

export type AuditLogDocument = InferSchemaType<typeof auditLogSchema>;

export const AuditLogModel = models.AuditLog ?? model('AuditLog', auditLogSchema);
