import 'server-only';

import type { ClientSession } from 'mongoose';

import { AuditLogModel } from '@/server/db/models/audit-log.model';

/**
 * Audit logging for financial and security events.
 *
 * Payloads are summarised by the caller. Secrets must never be passed in.
 */

export interface AuditEntry {
  businessId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  requestId?: string | null;
  ipHash?: string | null;
}

/** Write an audit record. */
export async function recordAudit(entry: AuditEntry, session?: ClientSession): Promise<void> {
  await AuditLogModel.create(
    [
      {
        businessId: entry.businessId,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: entry.before ?? null,
        after: entry.after ?? null,
        reason: entry.reason ?? null,
        requestId: entry.requestId ?? null,
        ipHash: entry.ipHash ?? null,
      },
    ],
    session ? { session } : undefined,
  );
}
