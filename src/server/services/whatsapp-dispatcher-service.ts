import 'server-only';

import { WhatsappMessageModel } from '@/server/db/models/whatsapp-message.model';
import { deliverMessage } from '@/server/services/whatsapp-notification-service';

/**
 * The WhatsApp outbox dispatcher.
 *
 * Messages are queued inside the transaction of the business event that caused
 * them, so they are durable, but delivery happens outside that transaction.
 * This dispatcher drains the queue.
 *
 * A message is claimed before it is sent, so two dispatchers running at the
 * same time never send the same message twice.
 */

/** How many messages one dispatch handles. */
export const DISPATCH_BATCH_SIZE = 25;

/** How many attempts a message gets before it is left for a manual retry. */
export const MAX_DELIVERY_ATTEMPTS = 5;

/** How long a claimed message is held before it becomes available again. */
const CLAIM_TIMEOUT_MINUTES = 10;

export interface DispatchResult {
  /** How many messages were claimed for this run. */
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  /** The ids of the messages that were handled. */
  messageIds: string[];
}

/**
 * Send the messages that are waiting.
 *
 * Only messages that are still queued are claimed, so a message that was
 * already sent is never sent twice.
 */
export async function dispatchQueuedMessages(
  options: { limit?: number; businessId?: string } = {},
): Promise<DispatchResult> {
  const limit = Math.min(options.limit ?? DISPATCH_BATCH_SIZE, 100);
  const filter: Record<string, unknown> = {
    status: 'queued',
    attempts: { $lt: MAX_DELIVERY_ATTEMPTS },
  };

  if (options.businessId) {
    filter.businessId = options.businessId;
  }

  const staleBefore = new Date(Date.now() - CLAIM_TIMEOUT_MINUTES * 60_000);

  // A message that was claimed but never finished is taken back, so a crashed
  // dispatcher does not strand a message.
  const candidates = await WhatsappMessageModel.find({
    ...filter,
    $or: [{ claimedAt: { $exists: false } }, { claimedAt: null }, { claimedAt: { $lt: staleBefore } }],
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select('_id')
    .lean<Array<{ _id: unknown }>>();

  const result: DispatchResult = {
    claimed: candidates.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    messageIds: [],
  };

  for (const candidate of candidates) {
    const messageId = String(candidate._id);

    // The claim is taken with a condition on the status, so only one
    // dispatcher wins the message.
    const claim = await WhatsappMessageModel.updateOne(
      { _id: candidate._id, status: 'queued' },
      { $set: { claimedAt: new Date() } },
    );

    if (claim.modifiedCount !== 1) {
      continue;
    }

    const delivery = await deliverMessage(messageId);

    result.messageIds.push(messageId);

    if (delivery.status === 'sent') {
      result.sent += 1;
    } else if (delivery.status === 'skipped') {
      result.skipped += 1;
    } else {
      result.failed += 1;
    }
  }

  return result;
}
