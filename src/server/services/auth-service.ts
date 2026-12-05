import 'server-only';

import { BusinessMembershipModel } from '@/server/db/models/membership.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { PasswordResetTokenModel } from '@/server/db/models/password-reset-token.model';
import { SessionModel } from '@/server/db/models/session.model';
import { UserModel } from '@/server/db/models/user.model';
import { withTransaction } from '@/server/db/client';
import { ApiError, ConflictError, UnauthorizedError, ValidationError } from '@/server/errors';
import { generateToken, hashPassword, hashToken, normalizeEmail, verifyPassword } from '@/server/auth/password';
import { env } from '@/server/env';

/**
 * Authentication service.
 *
 * Sessions are opaque server-side records. Only a hash of the session token is
 * stored, so a database read cannot be replayed as a live session.
 */

const PASSWORD_RESET_TTL_MINUTES = 30;
const MAX_FAILED_LOGINS = 8;
const LOCK_DURATION_MINUTES = 15;

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  business: {
    name: string;
    phone: string;
    address?: string | null;
  };
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
}

export interface RegisterResult {
  user: AuthenticatedUser;
  business: {
    id: string;
    name: string;
    currency: string;
    timezone: string;
  };
  sessionToken: string;
}

/**
 * Register a new owner and their business.
 *
 * The user, business and owner membership are created in one transaction so a
 * partial registration can never leave an orphan account.
 */
export async function registerUser(input: RegisterInput): Promise<RegisterResult> {
  const email = normalizeEmail(input.email);

  const existing = await UserModel.findOne({ email }).lean<{ _id: unknown } | null>();

  if (existing) {
    throw new ConflictError('An account with this email already exists.', 'CONFLICT');
  }

  const passwordHash = await hashPassword(input.password);

  const sessionToken = generateToken();

  const result = await withTransaction(async (session) => {
    const [user] = await UserModel.create(
      [
        {
          name: input.name.trim(),
          email,
          passwordHash,
          passwordChangedAt: new Date(),
        },
      ],
      { session },
    );

    const [business] = await BusinessModel.create(
      [
        {
          name: input.business.name.trim(),
          ownerName: input.name.trim(),
          phone: input.business.phone.trim(),
          address: input.business.address ? { line1: input.business.address } : {},
          currency: 'BDT',
          timezone: 'Asia/Dhaka',
          status: 'active',
        },
      ],
      { session },
    );

    await BusinessMembershipModel.create(
      [
        {
          businessId: business._id,
          userId: user._id,
          role: 'owner',
          status: 'active',
        },
      ],
      { session },
    );

    await SessionModel.create(
      [
        {
          userId: user._id,
          tokenHash: hashToken(sessionToken),
          expiresAt: new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000),
          lastSeenAt: new Date(),
        },
      ],
      { session },
    );

    return {
      user: { id: user._id.toString(), name: user.name, email: user.email },
      business: {
        id: business._id.toString(),
        name: business.name,
        currency: business.currency,
        timezone: business.timezone,
      },
    };
  });

  return { ...result, sessionToken };
}

export interface LoginResult {
  user: AuthenticatedUser;
  businesses: Array<{ id: string; name: string; role: string }>;
  activeBusinessId: string | null;
  sessionToken: string;
}

/**
 * Authenticate a user with email and password.
 *
 * The failure message is deliberately generic so the endpoint never reveals
 * whether an email exists.
 */
export async function loginUser(email: string, password: string): Promise<LoginResult> {
  const normalizedEmail = normalizeEmail(email);

  const user = await UserModel.findOne({ email: normalizedEmail })
    .select('+passwordHash')
    .lean<{
      _id: unknown;
      name: string;
      email: string;
      passwordHash: string;
      failedLoginCount: number;
      lockedUntil: Date | null;
      isDisabled: boolean;
    } | null>();

  const invalid = new UnauthorizedError('Invalid email or password.');

  if (!user) {
    // Spend comparable time so a missing account is not faster to detect.
    await verifyPassword(password, '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
    throw invalid;
  }

  if (user.isDisabled) {
    throw invalid;
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new UnauthorizedError('Too many failed attempts. Please try again later.');
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);

  if (!passwordMatches) {
    await UserModel.updateOne(
      { _id: user._id },
      {
        $inc: { failedLoginCount: 1 },
        $set: {
          lockedUntil:
            user.failedLoginCount + 1 >= MAX_FAILED_LOGINS
              ? new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000)
              : null,
        },
      },
    );

    throw invalid;
  }

  const sessionToken = generateToken();

  const userId = String(user._id);

  await UserModel.updateOne(
    { _id: user._id },
    { $set: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } },
  );

  await SessionModel.create({
    userId: user._id,
    tokenHash: hashToken(sessionToken),
    expiresAt: new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000),
    lastSeenAt: new Date(),
  });

  const memberships = await BusinessMembershipModel.find({ userId: user._id, status: 'active' })
    .populate<{ businessId: { _id: unknown; name: string } }>('businessId', 'name')
    .lean<Array<{ businessId: { _id: unknown; name: string }; role: string }>>();

  const businesses = memberships.map((membership) => ({
    id: String(membership.businessId._id),
    name: membership.businessId.name,
    role: membership.role,
  }));

  return {
    user: { id: userId, name: user.name, email: user.email },
    businesses,
    activeBusinessId: businesses[0]?.id ?? null,
    sessionToken,
  };
}

/** Resolve the user behind a raw session token. */
export async function resolveSession(token: string): Promise<AuthenticatedUser | null> {
  const session = await SessionModel.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  })
    .populate<{ userId: { _id: unknown; name: string; email: string } }>('userId', 'name email')
    .lean<{
      userId: { _id: unknown; name: string; email: string } | null;
    } | null>();

  if (!session?.userId) {
    return null;
  }

  return {
    id: String(session.userId._id),
    name: session.userId.name,
    email: session.userId.email,
  };
}

/** Revoke the session behind a raw token. */
export async function revokeSession(token: string): Promise<void> {
  await SessionModel.deleteOne({ tokenHash: hashToken(token) });
}

/** Revoke every session for a user. Used after a password change or reset. */
export async function revokeAllSessions(userId: string): Promise<void> {
  await SessionModel.deleteMany({ userId });
}

/**
 * Issue a password reset token.
 *
 * Returns the raw token only when the account exists. The caller always
 * responds with a generic message, so the endpoint never reveals whether an
 * email is registered.
 */
export async function createPasswordResetToken(email: string): Promise<{ token: string | null }> {
  const normalizedEmail = normalizeEmail(email);

  const user = await UserModel.findOne({ email: normalizedEmail, isDisabled: false }).lean<{ _id: unknown } | null>();

  if (!user) {
    return { token: null };
  }

  const token = generateToken();

  await PasswordResetTokenModel.create({
    userId: user._id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000),
  });

  // Invalidate any previously issued tokens for this user.
  await PasswordResetTokenModel.updateMany(
    { userId: user._id, usedAt: null },
    { $set: { usedAt: new Date() } },
  );

  return { token };
}

/**
 * Consume a password reset token and set the new password.
 * The token is single-use and every existing session is revoked.
 */
export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const record = await PasswordResetTokenModel.findOne({
    tokenHash: hashToken(token),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).lean<{ _id: unknown; userId: unknown } | null>();

  if (!record) {
    throw new ValidationError('This password reset link is invalid or has expired.');
  }

  const passwordHash = await hashPassword(newPassword);

  await withTransaction(async (session) => {
    await UserModel.updateOne(
      { _id: record.userId },
      { $set: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } },
      { session },
    );

    await PasswordResetTokenModel.updateOne(
      { _id: record._id },
      { $set: { usedAt: new Date() } },
      { session },
    );

    await SessionModel.deleteMany({ userId: record.userId }, { session });
  });
}

/** Change the password of a signed-in user after verifying the current one. */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await UserModel.findById(userId)
    .select('+passwordHash')
    .lean<{ passwordHash: string } | null>();

  if (!user) {
    throw new UnauthorizedError('Authentication is required.');
  }

  const matches = await verifyPassword(currentPassword, user.passwordHash);

  if (!matches) {
    throw new ValidationError('The current password is incorrect.', [
      { field: 'currentPassword', message: 'The current password is incorrect.' },
    ]);
  }

  const passwordHash = await hashPassword(newPassword);

  await UserModel.updateOne(
    { _id: userId },
    { $set: { passwordHash, passwordChangedAt: new Date() } },
  );

  await revokeAllSessions(userId);
}

/** Guard used by the middleware and route handlers. */
export function assertAuthenticated(user: AuthenticatedUser | null): asserts user is AuthenticatedUser {
  if (!user) {
    throw new ApiError('UNAUTHORIZED', 'Authentication is required.', 401);
  }
}
