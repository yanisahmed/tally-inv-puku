import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const MEMBERSHIP_ROLES = ['owner', 'manager', 'cashier', 'accountant'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/**
 * Explicit tenant authorization. Every business-scoped operation verifies an
 * active membership before touching data.
 */
const businessMembershipSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, enum: MEMBERSHIP_ROLES, required: true, default: 'owner' },
    status: { type: String, enum: ['active', 'revoked'], default: 'active', index: true },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'businessMemberships' },
);

applyConnectionGuard(businessMembershipSchema);

// A user holds at most one membership record per business.
businessMembershipSchema.index({ businessId: 1, userId: 1 }, { unique: true });
// Supports listing the businesses a user can access.
businessMembershipSchema.index({ userId: 1, status: 1 });

export type BusinessMembershipDocument = InferSchemaType<typeof businessMembershipSchema>;

export const BusinessMembershipModel =
  models.BusinessMembership ?? model('BusinessMembership', businessMembershipSchema);
