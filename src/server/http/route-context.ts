import 'server-only';

import { z } from 'zod';

import { IDEMPOTENCY_KEY_HEADER } from '@/lib/constants';
import { currentBusinessDate, type BusinessDate } from '@/lib/dates';
import { ValidationError } from '@/server/errors';
import { type IdempotencyContext } from '@/server/idempotency/hash';
import { requireUser } from '@/server/http/request-context';
import { requireBusinessMembership } from '@/server/db/tenant';
import { resolveRequestId } from '@/server/http/error-response';
import { parseJsonBody } from '@/server/validation/schemas';

/**
 * Shared route-handler helpers.
 *
 * Every business-scoped route resolves its tenant from the session, never
 * from a request field, so `businessId` can never be spoofed by a client.
 */

export interface BusinessRequestContext {
  businessId: string;
  userId: string;
  requestId: string;
}

/**
 * Resolve the authenticated user together with their active business.
 *
 * P0 has a single active business per user, so the first active membership
 * is the tenant context.
 */
export async function requireBusinessContext(request: Request): Promise<BusinessRequestContext> {
  const requestId = resolveRequestId(request.headers);
  const user = await requireUser(request);

  const membership = await findActiveMembership(user.id);

  if (!membership) {
    throw new ValidationError('No active business is associated with this account.');
  }

  await requireBusinessMembership(user.id, membership.businessId);

  return { businessId: membership.businessId, userId: user.id, requestId };
}

/** Find the user's active business membership. */
async function findActiveMembership(
  userId: string,
): Promise<{ businessId: string } | null> {
  const { BusinessMembershipModel } = await import('@/server/db/models/membership.model');

  const membership = await BusinessMembershipModel.findOne({ userId, status: 'active' })
    .sort({ createdAt: 1 })
    .lean<{ businessId: unknown } | null>();

  if (!membership) {
    return null;
  }

  return { businessId: String(membership.businessId) };
}

/** Parse and validate a JSON request body against a Zod schema. */
export async function parseBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
): Promise<z.infer<T>> {
  const raw = await parseJsonBody(request);

  if (raw === null) {
    throw new ValidationError('A JSON request body is required.');
  }

  const result = schema.safeParse(raw);

  if (!result.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  return result.data;
}

/** Read and validate the query string against a Zod schema. */
export function parseQuery<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
): z.infer<T> {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};

  for (const [key, value] of url.searchParams.entries()) {
    raw[key] = value;
  }

  const result = schema.safeParse(raw);

  if (!result.success) {
    throw new ValidationError(
      'The request contains invalid query parameters.',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  return result.data;
}

/** Read the idempotency key supplied by the client. */
export function readIdempotencyKey(request: Request): string | null {
  const key = request.headers.get(IDEMPOTENCY_KEY_HEADER)?.trim();

  if (!key) {
    return null;
  }

  return key;
}

/** Build the idempotency context for a route. */
export function idempotencyContext(
  context: BusinessRequestContext,
  route: string,
  key: string,
): IdempotencyContext {
  return {
    businessId: context.businessId,
    userId: context.userId,
    route,
    key,
  };
}

/**
 * Resolve the business date for a write.
 *
 * A user may post for an earlier date, but never for a future one.
 */
export function resolveBusinessDate(value: string | undefined | null): BusinessDate {
  const today = currentBusinessDate();

  if (!value) {
    return today;
  }

  if (value > today) {
    throw new ValidationError('A transaction cannot be dated in the future.', [
      { field: 'businessDate', message: 'The date cannot be later than today.' },
    ]);
  }

  return value;
}
