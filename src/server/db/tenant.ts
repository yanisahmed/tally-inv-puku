import 'server-only';

import type { ClientSession, Query } from 'mongoose';

import { BusinessMembershipModel } from '@/server/db/models/membership.model';
import { ForbiddenError } from '@/server/errors';

/**
 * Tenant isolation helpers.
 *
 * Every business-scoped query must go through one of these so that a
 * `businessId` filter can never be omitted by accident.
 */

export interface TenantContext {
  businessId: string;
  userId: string;
  role: 'owner' | 'manager' | 'cashier' | 'accountant';
}

/**
 * Verify the user holds an active membership in the business.
 * Throws a forbidden error when the membership is missing or revoked.
 */
export async function requireBusinessMembership(
  userId: string,
  businessId: string,
  session?: ClientSession,
): Promise<TenantContext> {
  const membership = await BusinessMembershipModel.findOne(
    { userId, businessId, status: 'active' },
    { role: 1 },
    session ? { session } : undefined,
  ).lean<{ role: TenantContext['role'] } | null>();

  if (!membership) {
    throw new ForbiddenError('You do not have access to this business.');
  }

  return { businessId, userId, role: membership.role };
}

/** Build a filter that is always scoped to a single business. */
export function buildBusinessFilter<T extends Record<string, unknown>>(
  businessId: string,
  additionalFilter?: T,
): Record<string, unknown> {
  return {
    ...(additionalFilter ?? ({} as T)),
    businessId,
  };
}

/**
 * Apply the tenant filter to a Mongoose query and return the lean result.
 * The query cannot run without a resolved business id.
 */
export async function findInBusiness<T>(
  query: Query<unknown, unknown, T>,
  businessId: string,
  session?: ClientSession,
): Promise<T | null> {
  if (!businessId) {
    throw new Error('A businessId is required for every business-scoped query.');
  }

  const scoped = query.where({ businessId });

  if (session) {
    scoped.session(session);
  }

  const result = await scoped.lean<T>().exec();
  return result ?? null;
}
