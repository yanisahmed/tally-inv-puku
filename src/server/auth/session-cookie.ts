import 'server-only';

import { cookies } from 'next/headers';

import { env } from '@/server/env';

/**
 * Session cookie management.
 *
 * The raw session token is only ever present in the HTTP-only cookie. The
 * database stores a SHA-256 hash of it, so a database leak cannot be replayed
 * as a live session.
 */

export const SESSION_COOKIE_NAME = env.SESSION_COOKIE_NAME;

export interface SessionCookieOptions {
  maxAgeSeconds?: number;
}

/** Session lifetime in seconds. */
export function sessionMaxAgeSeconds(): number {
  return env.SESSION_TTL_DAYS * 24 * 60 * 60;
}

/** Set the session cookie on the response. */
export function setSessionCookie(response: Response, token: string, maxAgeSeconds = sessionMaxAgeSeconds()): void {
  response.headers.set(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${env.NODE_ENV === 'production' ? '; Secure' : ''}`,
  );
}

/** Clear the session cookie. */

/** Clear the session cookie. */
export function clearSessionCookie(response: Response): void {
  response.headers.set(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${env.NODE_ENV === 'production' ? '; Secure' : ''}`,
  );
}

/** Read the raw session token from the request cookies. */
export async function readSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

/** Read the raw session token from an explicit cookie header value. */
export function readSessionTokenFromHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');

    if (name === SESSION_COOKIE_NAME) {
      return rest.join('=') || null;
    }
  }

  return null;
}
