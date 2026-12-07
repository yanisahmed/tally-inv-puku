import 'server-only';
import { applyConnectionGuard } from '@/server/db/connection-guard';

import { Schema, model, models, type InferSchemaType } from 'mongoose';

/**
 * Supplier ledger entry types.
 *
 * The supplier ledger mirrors the customer ledger but records the opposite
 * side of the trade, so it carries purchase-specific types of its own.
 */
export const SUPPLIER_LEDGER_ENTRY_TYPES = [
  'opening_balance',
  'purchase',
  'purchase_return',
  'payment',
  'adjustment',
  'reversal',
] as const;

export type SupplierLedgerEntryType = (typeof SUPPLIER_LEDGER_ENTRY_TYPES)[number];

/**
 * Immutable supplier account posting.
 *
 * A credit increases what the business owes the supplier, a debit reduces it.
 */
const supplierLedgerEntrySchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true, index: true },

    entryNumber: { type: String, required: true },

    businessDate: { type: Date, required: true },

    direction: { type: String, enum: ['credit', 'debit'], required: true },
    amountMinor: { type: Number, required: true, min: 0 },
    balanceAfterMinor: { type: Number, required: true },

    entryType: { type: String, enum: SUPPLIER_LEDGER_ENTRY_TYPES, required: true },

    sourceType: { type: String, required: true },
    sourceDocumentId: { type: Schema.Types.ObjectId, required: true },
    sourceLedgerEntryId: { type: Schema.Types.ObjectId, default: null },

    notes: { type: String, default: null, trim: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'supplierLedgerEntries' },
);

applyConnectionGuard(supplierLedgerEntrySchema);

supplierLedgerEntrySchema.index({ businessId: 1, entryNumber: 1 }, { unique: true });
supplierLedgerEntrySchema.index(
  { businessId: 1, sourceType: 1, sourceDocumentId: 1 },
  { unique: true },
);
supplierLedgerEntrySchema.index({ businessId: 1, supplierId: 1, businessDate: -1 });

export type SupplierLedgerEntryDocument = InferSchemaType<typeof supplierLedgerEntrySchema>;

export const SupplierLedgerEntryModel =
  models.SupplierLedgerEntry ?? model('SupplierLedgerEntry', supplierLedgerEntrySchema);
