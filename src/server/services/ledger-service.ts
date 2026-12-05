import 'server-only';

import type { ClientSession } from 'mongoose';

import { CustomerLedgerEntryModel } from '@/server/db/models/customer-ledger-entry.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { SupplierLedgerEntryModel } from '@/server/db/models/supplier-ledger-entry.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { buildDocumentNumber } from '@/lib/numbering';
import { nextDocumentSequence } from '@/server/services/numbering-service';

import type { LedgerEntryType } from '@/server/db/models/customer-ledger-entry.model';
import type { SupplierLedgerEntryType } from '@/server/db/models/supplier-ledger-entry.model';

/**
 * Ledger posting service.
 *
 * A ledger entry is an immutable posting derived from a source document. The
 * source document owns the money movement; the ledger owns the balance. The
 * unique compound index on (businessId, sourceType, sourceDocumentId) makes a
 * double posting impossible.
 */

export type CustomerLedgerDirection = 'debit' | 'credit';
export type SupplierLedgerDirection = 'credit' | 'debit';

export interface PostCustomerLedgerInput {
  businessId: string;
  customerId: string;
  createdBy: string;
  businessDate: Date;
  direction: CustomerLedgerDirection;
  amountMinor: number;
  entryType: LedgerEntryType;
  sourceType: string;
  sourceDocumentId: string;
  notes?: string | null;
}

export interface PostSupplierLedgerInput {
  businessId: string;
  supplierId: string;
  createdBy: string;
  businessDate: Date;
  direction: SupplierLedgerDirection;
  amountMinor: number;
  entryType: SupplierLedgerEntryType;
  sourceType: string;
  sourceDocumentId: string;
  notes?: string | null;
}

export interface LedgerPostingResult {
  entryId: string;
  balanceAfterMinor: number;
}

/**
 * Post a customer ledger entry and update the customer projection.
 *
 * A debit increases the receivable, a credit reduces it.
 */
export async function postCustomerLedgerEntry(
  input: PostCustomerLedgerInput,
  session: ClientSession,
): Promise<LedgerPostingResult> {
  const customer = await CustomerModel.findOne(
    { _id: input.customerId, businessId: input.businessId },
    { outstandingBalanceMinor: 1, totalBilledMinor: 1, totalPaidMinor: 1 },
    { session },
  ).lean<{
    outstandingBalanceMinor: number;
    totalBilledMinor: number;
    totalPaidMinor: number;
  } | null>();

  if (!customer) {
    throw new Error('Customer not found in this business.');
  }

  const balanceDelta = input.direction === 'debit' ? input.amountMinor : -input.amountMinor;
  const balanceAfterMinor = customer.outstandingBalanceMinor + balanceDelta;

  // A payment must never push the balance below zero.
  if (balanceAfterMinor < 0) {
    throw new Error('The posting would make the customer balance negative.');
  }

  const sequence = await nextDocumentSequence(
    input.businessId,
    'customerLedger',
    input.businessDate.getUTCFullYear(),
    session,
  );

  const entryNumber = buildDocumentNumber('customerLedger', sequence, businessDateForNumber(input.businessDate));

  const [entry] = await CustomerLedgerEntryModel.create(
    [
      {
        businessId: input.businessId,
        createdBy: input.createdBy,
        customerId: input.customerId,
        entryNumber,
        businessDate: input.businessDate,
        direction: input.direction,
        amountMinor: input.amountMinor,
        balanceAfterMinor,
        entryType: input.entryType,
        sourceType: input.sourceType,
        sourceDocumentId: input.sourceDocumentId,
        notes: input.notes ?? null,
      },
    ],
    { session },
  );

  const update: Record<string, number> = { outstandingBalanceMinor: balanceAfterMinor };

  if (input.entryType === 'sale' || input.entryType === 'opening_balance') {
    update.totalBilledMinor = customer.totalBilledMinor + input.amountMinor;
  }

  if (input.entryType === 'payment') {
    update.totalPaidMinor = customer.totalPaidMinor + input.amountMinor;
  }

  await CustomerModel.updateOne(
    { _id: input.customerId, businessId: input.businessId },
    { $set: update, $inc: { version: 1 } },
    { session },
  );

  return { entryId: entry._id.toString(), balanceAfterMinor };
}

/**
 * Post a supplier ledger entry and update the supplier projection.
 *
 * A credit increases the payable, a debit reduces it.
 */
export async function postSupplierLedgerEntry(
  input: PostSupplierLedgerInput,
  session: ClientSession,
): Promise<LedgerPostingResult> {
  const supplier = await SupplierModel.findOne(
    { _id: input.supplierId, businessId: input.businessId },
    { outstandingBalanceMinor: 1, totalPurchasedMinor: 1, totalPaidMinor: 1 },
    { session },
  ).lean<{
    outstandingBalanceMinor: number;
    totalPurchasedMinor: number;
    totalPaidMinor: number;
  } | null>();

  if (!supplier) {
    throw new Error('Supplier not found in this business.');
  }

  const balanceDelta = input.direction === 'credit' ? input.amountMinor : -input.amountMinor;
  const balanceAfterMinor = supplier.outstandingBalanceMinor + balanceDelta;

  if (balanceAfterMinor < 0) {
    throw new Error('The posting would make the supplier balance negative.');
  }

  const sequence = await nextDocumentSequence(
    input.businessId,
    'supplierLedger',
    input.businessDate.getUTCFullYear(),
    session,
  );

  const entryNumber = buildDocumentNumber('supplierLedger', sequence, businessDateForNumber(input.businessDate));

  const [entry] = await SupplierLedgerEntryModel.create(
    [
      {
        businessId: input.businessId,
        createdBy: input.createdBy,
        supplierId: input.supplierId,
        entryNumber,
        businessDate: input.businessDate,
        direction: input.direction,
        amountMinor: input.amountMinor,
        balanceAfterMinor,
        entryType: input.entryType,
        sourceType: input.sourceType,
        sourceDocumentId: input.sourceDocumentId,
        notes: input.notes ?? null,
      },
    ],
    { session },
  );

  const update: Record<string, number> = { outstandingBalanceMinor: balanceAfterMinor };

  if (input.entryType === 'purchase' || input.entryType === 'opening_balance') {
    update.totalPurchasedMinor = supplier.totalPurchasedMinor + input.amountMinor;
  }

  if (input.entryType === 'payment') {
    update.totalPaidMinor = supplier.totalPaidMinor + input.amountMinor;
  }

  await SupplierModel.updateOne(
    { _id: input.supplierId, businessId: input.businessId },
    { $set: update, $inc: { version: 1 } },
    { session },
  );

  return { entryId: entry._id.toString(), balanceAfterMinor };
}

/** Business date in YYYY-MM-DD form, used only for the document number year. */
function businessDateForNumber(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Current outstanding balance of a customer, derived from the ledger.
 * Used by the reconciliation check and the statements.
 */
export async function deriveCustomerBalance(
  businessId: string,
  customerId: string,
  session?: ClientSession,
): Promise<number> {
  const entries = await CustomerLedgerEntryModel.find({ businessId, customerId })
    .sort({ businessDate: 1, createdAt: 1 })
    .select('direction amountMinor')
    .lean<Array<{ direction: 'debit' | 'credit'; amountMinor: number }>>(
      session ? { session } : {},
    );

  return entries.reduce(
    (balance, entry) => (entry.direction === 'debit' ? balance + entry.amountMinor : balance - entry.amountMinor),
    0,
  );
}

/**
 * Current outstanding payable of a supplier, derived from the ledger.
 */
export async function deriveSupplierBalance(
  businessId: string,
  supplierId: string,
  session?: ClientSession,
): Promise<number> {
  const entries = await SupplierLedgerEntryModel.find({ businessId, supplierId })
    .sort({ businessDate: 1, createdAt: 1 })
    .select('direction amountMinor')
    .lean<Array<{ direction: 'credit' | 'debit'; amountMinor: number }>>(
      session ? { session } : {},
    );

  return entries.reduce(
    (balance, entry) => (entry.direction === 'credit' ? balance + entry.amountMinor : balance - entry.amountMinor),
    0,
  );
}
