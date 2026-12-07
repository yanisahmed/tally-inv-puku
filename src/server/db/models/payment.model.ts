import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const PAYMENT_DIRECTIONS = ['inbound', 'outbound'] as const;
export const PAYMENT_SOURCE_TYPES = [
  'customer_payment',
  'supplier_payment',
  'sale_payment',
  'purchase_payment',
  'expense_payment',
  'reversal',
] as const;

/**
 * Source document for actual money movement.
 *
 * The customer and supplier ledgers are derived postings that reference this
 * document, so the same money is never counted twice.
 */
const paymentSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },

    paymentNumber: { type: String, required: true },

    direction: { type: String, enum: PAYMENT_DIRECTIONS, required: true, index: true },
    counterpartyType: { type: String, enum: ['customer', 'supplier'], required: true },

    customerId: { type: Schema.Types.ObjectId, default: null, index: true },
    supplierId: { type: Schema.Types.ObjectId, default: null, index: true },

    amountMinor: { type: Number, required: true, min: 1 },
    method: { type: String, required: true },

    businessDate: { type: Date, required: true },

    reference: { type: String, default: null, trim: true, maxlength: 120 },
    notes: { type: String, default: null, trim: true, maxlength: 500 },

    status: { type: String, enum: ['posted', 'reversed'], default: 'posted', index: true },

    sourceType: { type: String, enum: PAYMENT_SOURCE_TYPES, required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, default: null },
    reversalOfPaymentId: { type: Schema.Types.ObjectId, default: null },

    reason: { type: String, default: null, trim: true, maxlength: 200 },

    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'payments' },
);

applyConnectionGuard(paymentSchema);

paymentSchema.index({ businessId: 1, paymentNumber: 1 }, { unique: true });
paymentSchema.index({ businessId: 1, businessDate: -1 });
paymentSchema.index({ businessId: 1, customerId: 1, businessDate: -1 });
paymentSchema.index({ businessId: 1, supplierId: 1, businessDate: -1 });
paymentSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export type PaymentDocument = InferSchemaType<typeof paymentSchema>;

export const PaymentModel = models.Payment ?? model('Payment', paymentSchema);
