import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Customer master and the maintained balance projection.
 *
 * The projection is derived from the customer ledger and is updated in the
 * same transaction as every posting.
 */
const customerSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    // The language this contact reads, used for their messages. When it is
    // empty the business default applies.
    locale: { type: String, enum: ['en', 'bn'], default: null },
    address: { type: String, trim: true, default: null, maxlength: 200 },
    notes: { type: String, trim: true, default: null, maxlength: 500 },

    openingBalanceMinor: { type: Number, required: true, default: 0, min: 0 },
    totalBilledMinor: { type: Number, required: true, default: 0 },
    totalPaidMinor: { type: Number, required: true, default: 0 },
    outstandingBalanceMinor: { type: Number, required: true, default: 0 },

    isArchived: { type: Boolean, default: false, index: true },
    version: { type: Number, required: true, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'customers' },
);

applyConnectionGuard(customerSchema);

customerSchema.index({ businessId: 1, isArchived: 1, name: 1 });
customerSchema.index({ businessId: 1, phone: 1 });

export type CustomerDocument = InferSchemaType<typeof customerSchema>;

export const CustomerModel = models.Customer ?? model('Customer', customerSchema);
