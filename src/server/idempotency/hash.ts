import { createHash } from 'node:crypto';

import { z } from 'zod';

import { ApiError } from '@/server/errors';

export interface IdempotencyContext {
  businessId: string;
  userId: string;
  route: string;
  key: string;
}

export interface IdempotencyReplay {
  status: number;
  body: unknown;
}

/** Stable hash of the request payload used to detect key reuse with a different body. */
export function hashRequestPayload(payload: unknown): string {
  return `sha256:${createHash('sha256').update(stableStringify(payload)).digest('hex')}`;
}

/**
 * Deterministic JSON serialisation. Object keys are sorted so that two
 * semantically identical payloads always produce the same hash regardless of
 * key insertion order.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null) ?? 'null';
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(',')}}`;
}

/** Validate the shape of an `Idempotency-Key` header value. */
export function parseIdempotencyKey(value: string | null): string {
  if (!value || value.trim() === '') {
    throw new ApiError('IDEMPOTENCY_KEY_REQUIRED', 'An Idempotency-Key header is required for this operation.', 400);
  }

  const trimmed = value.trim();

  if (trimmed.length < 8 || trimmed.length > 200) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'The Idempotency-Key header must be between 8 and 200 characters.',
      422,
    );
  }

  return trimmed;
}

/** Schema for the persisted idempotency record shape used by the service. */
export const idempotencyRecordSchema = z.object({
  businessId: z.string().min(1),
  userId: z.string().min(1),
  route: z.string().min(1),
  key: z.string().min(1),
  requestHash: z.string().min(1),
  responseStatus: z.number().int(),
  responseBody: z.unknown(),
});

export type IdempotencyRecord = z.infer<typeof idempotencyRecordSchema>;
