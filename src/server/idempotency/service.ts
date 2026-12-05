import 'server-only';

import type { ClientSession } from 'mongoose';

import { IDEMPOTENCY_TTL_HOURS } from '@/lib/constants';
import { ApiError } from '@/server/errors';
import { IdempotencyKeyModel } from '@/server/db/models/idempotency-key.model';
import { hashRequestPayload, type IdempotencyContext } from '@/server/idempotency/hash';

export interface IdempotencyOutcome<T> {
  /** True when the original response was replayed instead of re-executing. */
  replayed: boolean;
  status: number;
  body: T;
}

/**
 * Reserve an idempotency key for the given request.
 *
 * - A key that has never been seen is reserved and the caller executes the work.
 * - A key with the same payload replays the stored response.
 * - A key with a different payload raises a 409 conflict.
 */
export async function beginIdempotentRequest<T>(
  context: IdempotencyContext,
  payload: unknown,
  session?: ClientSession,
): Promise<IdempotencyOutcome<T> | null> {
  const requestHash = hashRequestPayload(payload);
  const expiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000);

  const existing = await IdempotencyKeyModel.findOne(
    { businessId: context.businessId, route: context.route, key: context.key },
    null,
    session ? { session } : undefined,
  ).lean<{
    requestHash: string;
    responseStatus: number;
    responseBody: unknown;
  } | null>();

  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new ApiError(
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used with a different request body.',
        409,
      );
    }

    return {
      replayed: true,
      status: existing.responseStatus,
      body: existing.responseBody as T,
    };
  }

  // Reserve the key. A concurrent request with the same key may win the race.
  try {
    await IdempotencyKeyModel.create(
      [
        {
          businessId: context.businessId,
          userId: context.userId,
          route: context.route,
          key: context.key,
          requestHash,
          responseStatus: 0,
          responseBody: null,
          lockedAt: new Date(),
          expiresAt,
        },
      ],
      session ? { session } : undefined,
    );
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      // Another request reserved the key first. Re-read and replay it.
      const stored = await IdempotencyKeyModel.findOne(
        { businessId: context.businessId, route: context.route, key: context.key },
        null,
        session ? { session } : undefined,
      ).lean<{ requestHash: string; responseStatus: number; responseBody: unknown } | null>();

      if (stored && stored.requestHash === requestHash && stored.responseStatus > 0) {
        return { replayed: true, status: stored.responseStatus, body: stored.responseBody as T };
      }

      throw new ApiError(
        'CONFLICT',
        'An identical request is already being processed. Please retry shortly.',
        409,
      );
    }

    throw error;
  }

  return null;
}

/** Persist the successful response so a retry can replay it. */
export async function completeIdempotentRequest(
  context: IdempotencyContext,
  status: number,
  body: unknown,
  session?: ClientSession,
): Promise<void> {
  await IdempotencyKeyModel.updateOne(
    { businessId: context.businessId, route: context.route, key: context.key },
    { $set: { responseStatus: status, responseBody: body, lockedAt: null } },
    session ? { session } : undefined,
  );
}

/** Release a reserved key after a failure so the client can retry cleanly. */
export async function releaseIdempotentRequest(
  context: IdempotencyContext,
  session?: ClientSession,
): Promise<void> {
  await IdempotencyKeyModel.deleteOne(
    { businessId: context.businessId, route: context.route, key: context.key, responseStatus: 0 },
    session ? { session } : undefined,
  );
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}
