import 'server-only';

import { SupplierLedgerEntryModel } from '@/server/db/models/supplier-ledger-entry.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { PurchaseModel } from '@/server/db/models/purchase.model';
import { withTransaction } from '@/server/db/client';
import { NotFoundError, ValidationError } from '@/server/errors';
import { postSupplierLedgerEntry } from '@/server/services/ledger-service';
import { recordAudit } from '@/server/services/audit-service';
import { queueWelcome } from '@/server/services/whatsapp-notification-service';
import { businessDateRange, type BusinessDate } from '@/lib/dates';

/**
 * Supplier service.
 *
 * Mirrors the customer service. A supplier's payable projection is written in
 * the same transaction as its ledger posting.
 */

export interface CreateSupplierInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  name: string;
  phone: string;
  /** The language this supplier reads, used for their messages. */
  locale?: 'en' | 'bn' | null;
  address?: string | null;
  notes?: string | null;
  openingBalanceMinor: number;
  requestId?: string | null;
}

export interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  /** The language this contact reads, used for their messages. */
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  totalPurchasedMinor: number;
  totalPaidMinor: number;
  outstandingBalanceMinor: number;
  isArchived: boolean;
}

interface SupplierRecord {
  _id: unknown;
  name: string;
  phone: string;
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  totalPurchasedMinor: number;
  totalPaidMinor: number;
  outstandingBalanceMinor: number;
  isArchived: boolean;
}

export async function createSupplier(input: CreateSupplierInput): Promise<SupplierSummary> {
  if (!input.name || input.name.trim().length === 0) {
    throw new ValidationError('A supplier name is required.', [
      { field: 'name', message: 'Enter the supplier name.' },
    ]);
  }

  if (!input.phone || input.phone.trim().length === 0) {
    throw new ValidationError('A phone number is required.', [
      { field: 'phone', message: 'Enter a phone number.' },
    ]);
  }

  if (input.openingBalanceMinor < 0) {
    throw new ValidationError('The opening payable cannot be negative.', [
      { field: 'openingBalanceMinor', message: 'Enter an opening payable of zero or more.' },
    ]);
  }

  return withTransaction(async (session) => {
    const [supplier] = await SupplierModel.create(
      [
        {
          businessId: input.businessId,
          name: input.name.trim(),
          phone: input.phone.trim(),
          locale: input.locale ?? null,
          address: input.address?.trim() || null,
          notes: input.notes?.trim() || null,
          openingBalanceMinor: input.openingBalanceMinor,
          totalPurchasedMinor: 0,
          totalPaidMinor: 0,
          outstandingBalanceMinor: 0,
          isArchived: false,
          version: 1,
        },
      ],
      { session },
    );

    const supplierId = String(supplier._id);

    // An opening payable creates no cash movement and is excluded from
    // period purchase and payment totals.
    if (input.openingBalanceMinor > 0) {
      await postSupplierLedgerEntry(
        {
          businessId: input.businessId,
          supplierId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'credit',
          amountMinor: input.openingBalanceMinor,
          entryType: 'opening_balance',
          sourceType: 'opening_balance',
          sourceDocumentId: supplierId,
          notes: 'Opening payable',
        },
        session,
      );
    }

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: supplierId,
        after: { name: supplier.name, openingBalanceMinor: input.openingBalanceMinor },
        requestId: input.requestId ?? null,
      },
      session,
    );

    // Queue the welcome message inside the same transaction, so a message
    // is never sent for an account that was not created.
    const businessName = await BusinessModel.findById(input.businessId)
      .session(session)
      .select('name')
      .lean<{ name: string } | null>();

    await queueWelcome(
      {
        businessId: input.businessId,
        businessName: businessName?.name ?? 'Business',
        counterpartyType: 'supplier',
        counterpartyId: supplierId,
        counterpartyName: supplier.name,
        toPhone: supplier.phone,
        counterpartyLocale: supplier.locale ?? null,
        businessDate: input.businessDate,
        sourceType: 'supplier',
      },
      session,
    );

    const stored = await SupplierModel.findById(supplier._id)
      .session(session)
      .lean<SupplierRecord | null>();

    return toSupplierSummary(stored!);
  });
}

/**
 * Fields a supplier update may change.
 *
 * The opening payable and the balance projection are never included: the
 * opening payable is a ledger posting and the balance only moves through a
 * purchase, a payment or a return.
 */
export interface UpdateSupplierInput {
  businessId: string;
  createdBy: string;
  supplierId: string;
  name?: string;
  phone?: string;
  /** The language this contact reads, used for their messages. */
  locale?: 'en' | 'bn' | null;
  address?: string | null;
  notes?: string | null;
  requestId?: string | null;
}

export async function updateSupplier(input: UpdateSupplierInput): Promise<SupplierSummary> {
  if (input.name !== undefined && input.name.trim().length === 0) {
    throw new ValidationError('A supplier name is required.', [
      { field: 'name', message: 'Enter the supplier name.' },
    ]);
  }

  if (input.phone !== undefined && input.phone.trim().length === 0) {
    throw new ValidationError('A phone number is required.', [
      { field: 'phone', message: 'Enter a phone number.' },
    ]);
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name.trim();
  if (input.phone !== undefined) update.phone = input.phone.trim();
  if (input.locale !== undefined) update.locale = input.locale ?? null;
  if (input.address !== undefined) update.address = input.address?.trim() || null;
  if (input.notes !== undefined) update.notes = input.notes?.trim() || null;

  const supplier = await SupplierModel.findOneAndUpdate(
    { _id: input.supplierId, businessId: input.businessId },
    { $set: update, $inc: { version: 1 } },
    { new: true },
  ).lean<SupplierRecord | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  await recordAudit({
    businessId: input.businessId,
    actorUserId: input.createdBy,
    action: 'supplier.updated',
    entityType: 'supplier',
    entityId: input.supplierId,
    after: update,
    requestId: input.requestId ?? null,
  });

  return toSupplierSummary(supplier);
}

/**
 * Archive a supplier.
 *
 * The supplier is archived rather than deleted so that past purchases and
 * payments keep referring to them. It can be restored later.
 */
export async function archiveSupplier(
  businessId: string,
  supplierId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const supplier = await SupplierModel.findOneAndUpdate(
    { _id: supplierId, businessId },
    { $set: { isArchived: true }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'supplier.archived',
    entityType: 'supplier',
    entityId: supplierId,
    after: { name: supplier.name, isArchived: true },
    requestId: requestId ?? null,
  });
}

/** Restore an archived supplier so they can be billed again. */
export async function restoreSupplier(
  businessId: string,
  supplierId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const supplier = await SupplierModel.findOneAndUpdate(
    { _id: supplierId, businessId, isArchived: true },
    { $set: { isArchived: false }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'supplier.restored',
    entityType: 'supplier',
    entityId: supplierId,
    after: { name: supplier.name, isArchived: false },
    requestId: requestId ?? null,
  });
}

export interface ListSuppliersOptions {
  businessId: string;
  page: number;
  limit: number;
  search?: string;
  outstandingStatus?: 'has_due' | 'settled';
  sort?: 'name' | 'balance' | 'updatedAt';
  status?: 'active' | 'archived' | 'all';
}

export async function listSuppliers(options: ListSuppliersOptions): Promise<{
  items: SupplierSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}> {
  const filter: Record<string, unknown> = { businessId: options.businessId };

  // The list shows active suppliers by default; an archived supplier stays
  // reachable through the archived filter so it can be restored.
  if (options.status && options.status !== 'all') {
    filter.isArchived = options.status === 'archived';
  } else if (!options.status) {
    filter.isArchived = false;
  }

  if (options.search) {
    const escaped = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { phone: { $regex: escaped, $options: 'i' } },
    ];
  }

  if (options.outstandingStatus === 'has_due') {
    filter.outstandingBalanceMinor = { $gt: 0 };
  } else if (options.outstandingStatus === 'settled') {
    filter.outstandingBalanceMinor = { $lte: 0 };
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    name: { name: 1 },
    balance: { outstandingBalanceMinor: -1 },
    updatedAt: { updatedAt: -1 },
  };

  const [suppliers, total] = await Promise.all([
    SupplierModel.find(filter)
      .sort(sortMap[options.sort ?? 'name'])
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean<SupplierRecord[]>(),
    SupplierModel.countDocuments(filter),
  ]);

  return {
    items: suppliers.map((supplier) => toSupplierSummary(supplier)),
    page: options.page,
    limit: options.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.limit)),
  };
}

export interface SupplierLedgerEntryView {
  id: string;
  businessDate: string;
  direction: 'credit' | 'debit';
  amountMinor: number;
  balanceAfterMinor: number;
  entryType: string;
  sourceType: string;
  sourceDocumentId: string;
  notes: string | null;
}

export interface SupplierLedgerView {
  supplier: SupplierSummary;
  entries: SupplierLedgerEntryView[];
  page: number;
  total: number;
  totalPages: number;
}

export async function getSupplierLedger(
  businessId: string,
  supplierId: string,
  options: { from?: BusinessDate; to?: BusinessDate; page?: number; limit?: number },
): Promise<SupplierLedgerView> {
  const supplier = await SupplierModel.findOne({ _id: supplierId, businessId }).lean<SupplierRecord | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  const page = options.page ?? 1;
  const limit = options.limit ?? 25;

  const filter: Record<string, unknown> = { businessId, supplierId };

  if (options.from && options.to) {
    const range = businessDateRange(options.from, options.to);
    filter.businessDate = { $gte: range.gte, $lt: range.lt };
  }

  const [entries, total] = await Promise.all([
    SupplierLedgerEntryModel.find(filter)
      .sort({ businessDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<
        Array<{
          _id: unknown;
          businessDate: Date;
          direction: 'credit' | 'debit';
          amountMinor: number;
          balanceAfterMinor: number;
          entryType: string;
          sourceType: string;
          sourceDocumentId: unknown;
          notes: string | null;
        }>
      >(),
    SupplierLedgerEntryModel.countDocuments(filter),
  ]);

  return {
    supplier: toSupplierSummary(supplier),
    entries: entries.map((entry) => ({
      id: String(entry._id),
      businessDate: entry.businessDate.toISOString().slice(0, 10),
      direction: entry.direction,
      amountMinor: entry.amountMinor,
      balanceAfterMinor: entry.balanceAfterMinor,
      entryType: entry.entryType,
      sourceType: entry.sourceType,
      sourceDocumentId: String(entry.sourceDocumentId),
      notes: entry.notes,
    })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export interface SupplierPurchaseActivity {
  id: string;
  purchaseNumber: string;
  businessDate: string;
  paymentMode: 'cash' | 'partial' | 'credit';
  status: string;
  totalMinor: number;
  paidMinor: number;
  payableMinor: number;
  notes: string | null;
}

/**
 * Every purchase made from a supplier, whatever the payment mode.
 *
 * The ledger only carries what the business still owes, so a cash purchase is
 * missing from it. This list is the full history of the account.
 */
export async function getSupplierPurchaseActivity(
  businessId: string,
  supplierId: string,
  options: { from?: BusinessDate; to?: BusinessDate; page?: number; limit?: number },
): Promise<{
  items: SupplierPurchaseActivity[];
  page: number;
  total: number;
  totalPages: number;
}> {
  const page = options.page ?? 1;
  const limit = options.limit ?? 25;

  const filter: Record<string, unknown> = { businessId, supplierId };

  if (options.from && options.to) {
    const range = businessDateRange(options.from, options.to);
    filter.businessDate = { $gte: range.gte, $lt: range.lt };
  }

  const [purchases, total] = await Promise.all([
    PurchaseModel.find(filter)
      .sort({ businessDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<
        Array<{
          _id: unknown;
          purchaseNumber: string;
          businessDate: Date;
          paymentMode: 'cash' | 'partial' | 'credit';
          status: string;
          totalMinor: number;
          paidMinor: number;
          payableMinor: number;
          notes: string | null;
        }>
      >(),
    PurchaseModel.countDocuments(filter),
  ]);

  return {
    items: purchases.map((purchase) => ({
      id: String(purchase._id),
      purchaseNumber: purchase.purchaseNumber,
      businessDate: purchase.businessDate.toISOString().slice(0, 10),
      paymentMode: purchase.paymentMode,
      status: purchase.status,
      totalMinor: purchase.totalMinor,
      paidMinor: purchase.paidMinor,
      payableMinor: purchase.payableMinor,
      notes: purchase.notes,
    })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export interface SupplierStatementView {
  supplier: SupplierSummary;
  openingBalanceMinor: number;
  entries: SupplierLedgerEntryView[];
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  from: BusinessDate;
  to: BusinessDate;
}

export async function getSupplierStatement(
  businessId: string,
  supplierId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<SupplierStatementView> {
  const supplier = await SupplierModel.findOne({ _id: supplierId, businessId }).lean<SupplierRecord | null>();

  if (!supplier) {
    throw new NotFoundError('Supplier not found in this business.');
  }

  const range = businessDateRange(from, to);

  const entries = await SupplierLedgerEntryModel.find({
    businessId,
    supplierId,
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: 1, createdAt: 1 })
    .lean<
      Array<{
        _id: unknown;
        businessDate: Date;
        direction: 'credit' | 'debit';
        amountMinor: number;
        balanceAfterMinor: number;
        entryType: string;
        sourceType: string;
        sourceDocumentId: unknown;
        notes: string | null;
      }>
    >();

  const openingBalanceMinor =
    entries.length > 0
      ? entries[0].balanceAfterMinor - signedAmount(entries[0])
      : supplier.outstandingBalanceMinor;

  const totalDebitMinor = entries
    .filter((entry) => entry.direction === 'debit')
    .reduce((total, entry) => total + entry.amountMinor, 0);

  const totalCreditMinor = entries
    .filter((entry) => entry.direction === 'credit')
    .reduce((total, entry) => total + entry.amountMinor, 0);

  return {
    supplier: toSupplierSummary(supplier),
    openingBalanceMinor,
    entries: entries.map((entry) => ({
      id: String(entry._id),
      businessDate: entry.businessDate.toISOString().slice(0, 10),
      direction: entry.direction,
      amountMinor: entry.amountMinor,
      balanceAfterMinor: entry.balanceAfterMinor,
      entryType: entry.entryType,
      sourceType: entry.sourceType,
      sourceDocumentId: String(entry.sourceDocumentId),
      notes: entry.notes,
    })),
    totalDebitMinor,
    totalCreditMinor,
    closingBalanceMinor: supplier.outstandingBalanceMinor,
    from,
    to,
  };
}

function signedAmount(entry: { direction: 'credit' | 'debit'; amountMinor: number }): number {
  return entry.direction === 'credit' ? entry.amountMinor : -entry.amountMinor;
}

/** Convert a stored supplier into the API shape. */
export function toSupplierSummary(supplier: SupplierRecord): SupplierSummary {
  return {
    id: String(supplier._id),
    name: supplier.name,
    phone: supplier.phone,
    locale: supplier.locale ?? null,
    address: supplier.address,
    notes: supplier.notes,
    openingBalanceMinor: supplier.openingBalanceMinor,
    totalPurchasedMinor: supplier.totalPurchasedMinor,
    totalPaidMinor: supplier.totalPaidMinor,
    outstandingBalanceMinor: supplier.outstandingBalanceMinor,
    isArchived: supplier.isArchived,
  };
}
