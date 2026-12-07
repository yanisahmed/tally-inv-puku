import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Authentication identity. A user is independent of any business; access to a
 * business is granted through an active business membership.
 */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
    },
    // Never selected by default; the login service opts in explicitly.
    passwordHash: { type: String, required: true, select: false },
    emailVerifiedAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    isDisabled: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'users' },
);

applyConnectionGuard(userSchema);

export type UserDocument = InferSchemaType<typeof userSchema>;

export const UserModel = models.User ?? model('User', userSchema);
