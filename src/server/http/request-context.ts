import 'server-only';

import { z } from 'zod';

import { readSessionTokenFromHeader } from '@/server/auth/session-cookie';
import { resolveSession, type AuthenticatedUser } from '@/server/services/auth-service';
import { UnauthorizedError } from '@/server/errors';

/**
 * Request context resolution.
 *
 * The tenant context is always derived from the session, never from a
 * client-supplied business id.
 */

export interface RequestContext {
  user: AuthenticatedUser;
  requestId: string;
}

export interface BusinessContext extends RequestContext {
  businessId: string;
}

/** Resolve the authenticated user for a request. Returns null when absent. */
export async function resolveRequestUser(request: Request): Promise<AuthenticatedUser | null> {
  const token = readSessionTokenFromHeader(request.headers.get('cookie'));

  if (!token) {
    return null;
  }

  return resolveSession(token);
}

/** Resolve the authenticated user or throw a 401. */
export async function requireUser(request: Request): Promise<AuthenticatedUser> {
  const user = await resolveRequestUser(request);

  if (!user) {
    throw new UnauthorizedError('Authentication is required.');
  }

  return user;
}

/** Email schema shared by register, login and password reset. */
export const emailSchema = z
  .string()
  .trim()
  .min(3, 'Email is required.')
  .max(200, 'Email is too long.')
  .email('Enter a valid email address.');

/** Password schema shared by register and password change. */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(200, 'Password is too long.');
