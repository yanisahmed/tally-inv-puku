import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

export const LEDGER_ENTRY_TYPES = [
  'opening_balance',
  'sale',
  'sale_return',
  'payment',
  'adjustment',
  'reversal',
] as const;

export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/**
 * Immutable customer account posting.
 *
 * A debit increases what the customer owes the business, a credit reduces it.
 * The unique compound index on the source document guarantees that one source
 * document produces at most one posting.
 */
const customerLedgerEntrySchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true, index: true },

    entryNumber: { type: String, required: true },

    businessDate: { type: Date, required: true },

    direction: { type: String, enum: ['debit', 'credit'], required: true },
    amountMinor: { type: Number, required: true, min: 0 },
    balanceAfterMinor: { type: Number, required: true },

    entryType: { type: String, enum: LEDGER_ENTRY_TYPES, required: true },

    sourceType: { type: String, required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, required: true },
    sourceLedgerEntryId: { type: Schema.Types.ObjectId, default: null },

    notes: { type: String, default: null, trim: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'customerLedgerEntries' },
);

applyConnectionGuard(customerLedgerEntrySchema);

customerLedgerEntrySchema.index({ businessId: 1, entryNumber: 1 }, { unique: true });
// Prevents a source document from posting twice.
customerLedgerEntrySchema.index(
  { businessId: 1, sourceType: 1, sourceDocumentId: 1 },
  { unique: true },
);
customerLedgerEntrySchema.index({ businessId: 1, customerId: 1, businessDate: -1 });

export type CustomerLedgerEntryDocument = InferSchemaType<typeof customerLedgerEntrySchema>;

export const CustomerLedgerEntryModel =
  models.CustomerLedgerEntry ?? model('CustomerLedgerEntry', customerLedgerEntrySchema);
