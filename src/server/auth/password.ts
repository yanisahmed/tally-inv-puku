import 'server-only';

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

import bcrypt from 'bcryptjs';

/**
 * Password hashing and token helpers.
 *
 * bcrypt is used as the runtime-compatible adaptive hash. The cost factor is
 * kept at the default so verification stays fast in test environments while
 * production benefits from the standard 10-round default.
 */

const BCRYPT_ROUNDS = 10;

/** Hash a plaintext password. The password is never trimmed before hashing. */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** Verify a plaintext password against a stored hash. */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

/**
 * Password policy. Eight characters minimum, and the password must not be
 * entirely whitespace. The password itself is never trimmed.
 */
export function validatePasswordStrength(password: string): { ok: true } | { ok: false; message: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { ok: false, message: 'Password must be at least 8 characters long.' };
  }

  if (password.trim().length === 0) {
    return { ok: false, message: 'Password cannot consist only of whitespace.' };
  }

  if (password.length > 200) {
    return { ok: false, message: 'Password is too long.' };
  }

  return { ok: true };
}

/** Generate cryptographically random session or reset token material. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Hash a token for storage. Only the hash is persisted. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function safeCompareHex(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

/** Hash an IP address so audit records never store a raw address. */
export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) {
    return null;
  }

  return createHash('sha256').update(ip).digest('hex');
}

/** Normalize an email for storage and lookup. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
