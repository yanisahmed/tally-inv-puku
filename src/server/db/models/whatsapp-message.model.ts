import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const WHATSAPP_MESSAGE_KINDS = [
  'sale_receipt',
  'purchase_receipt',
  'welcome',
  // A payment received from a customer or made to a supplier.
  'payment_receipt',
  // The full account activity, shared by hand.
  'account_statement',
] as const;

export const WHATSAPP_MESSAGE_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'failed',
  'skipped',
] as const;

/**
 * A queued WhatsApp message.
 *
 * The document is the durable record of an intent to message someone. It is
 * written inside the same transaction as the business event that caused it, so
 * a message is never lost because a transaction rolled back, and a message is
 * never sent for an event that did not happen.
 *
 * Delivery itself always happens outside the transaction.
 */
const whatsappMessageSchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },

    kind: { type: String, enum: WHATSAPP_MESSAGE_KINDS, required: true, index: true },
    // The counterparty the message is addressed to.
    counterpartyType: { type: String, enum: ['customer', 'supplier'], required: true },
    counterpartyId: { type: Schema.Types.ObjectId, default: null, index: true },
    counterpartyName: { type: String, required: true },
    // The number the message was sent to, kept so the log shows the target
    // even after the contact record changes.
    toPhone: { type: String, required: true },

    locale: { type: String, enum: ['en', 'bn'], required: true, default: 'en' },

    // The rendered message, so a retry sends exactly the same text.
    body: { type: String, required: true },

    // The business event that triggered the message.
    sourceType: { type: String, required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, default: null, index: true },
    sourceDocumentNumber: { type: String, default: null },

    status: { type: String, enum: WHATSAPP_MESSAGE_STATUSES, default: 'queued', index: true },
    attempts: { type: Number, required: true, default: 0 },
    // Set while a dispatcher is sending the message, so two dispatchers never
    // send the same message twice.
    claimedAt: { type: Date, default: null },
    lastError: { type: String, default: null, trim: true, maxlength: 500 },
    sentAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: true }, collection: 'whatsappMessages' },
);

applyConnectionGuard(whatsappMessageSchema);

whatsappMessageSchema.index({ businessId: 1, createdAt: -1 });
whatsappMessageSchema.index({ businessId: 1, status: 1, createdAt: -1 });
// One message per business event, so a retried request cannot queue twice.
whatsappMessageSchema.index(
  { businessId: 1, sourceType: 1, sourceDocumentId: 1, kind: 1 },
  { unique: true, partialFilterExpression: { sourceDocumentId: { $type: 'objectId' } } },
);

export type WhatsappMessageDocument = InferSchemaType<typeof whatsappMessageSchema>;

export const WhatsappMessageModel =
  models.WhatsappMessage ?? model('WhatsappMessage', whatsappMessageSchema);
