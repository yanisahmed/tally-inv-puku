import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Supplier master and the maintained payable projection.
 */
const supplierSchema = new Schema(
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
    totalPurchasedMinor: { type: Number, required: true, default: 0 },
    totalPaidMinor: { type: Number, required: true, default: 0 },
    outstandingBalanceMinor: { type: Number, required: true, default: 0 },

    isArchived: { type: Boolean, default: false, index: true },
    version: { type: Number, required: true, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'suppliers' },
);

applyConnectionGuard(supplierSchema);

supplierSchema.index({ businessId: 1, isArchived: 1, name: 1 });
supplierSchema.index({ businessId: 1, phone: 1 });

export type SupplierDocument = InferSchemaType<typeof supplierSchema>;

export const SupplierModel = models.Supplier ?? model('Supplier', supplierSchema);
