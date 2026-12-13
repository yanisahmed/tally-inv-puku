import 'server-only';

import { CustomerLedgerEntryModel } from '@/server/db/models/customer-ledger-entry.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { SaleModel } from '@/server/db/models/sale.model';
import { withTransaction } from '@/server/db/client';
import { NotFoundError, ValidationError } from '@/server/errors';
import { postCustomerLedgerEntry } from '@/server/services/ledger-service';
import { recordAudit } from '@/server/services/audit-service';
import { queueWelcome } from '@/server/services/whatsapp-notification-service';
import { businessDateRange, type BusinessDate } from '@/lib/dates';

/**
 * Customer service.
 *
 * The customer document holds a balance projection; the ledger holds the
 * postings. Both are written together so they always reconcile.
 */

export interface CreateCustomerInput {
  businessId: string;
  createdBy: string;
  businessDate: Date;
  name: string;
  phone: string;
  /** The language this customer reads, used for their messages. */
  locale?: 'en' | 'bn' | null;
  address?: string | null;
  notes?: string | null;
  openingBalanceMinor: number;
  requestId?: string | null;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  /** The language this contact reads, used for their messages. */
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  totalBilledMinor: number;
  totalPaidMinor: number;
  outstandingBalanceMinor: number;
  isArchived: boolean;
}

interface CustomerRecord {
  _id: unknown;
  name: string;
  phone: string;
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  totalBilledMinor: number;
  totalPaidMinor: number;
  outstandingBalanceMinor: number;
  isArchived: boolean;
}

export async function createCustomer(input: CreateCustomerInput): Promise<CustomerSummary> {
  if (!input.name || input.name.trim().length === 0) {
    throw new ValidationError('A customer name is required.', [
      { field: 'name', message: 'Enter the customer name.' },
    ]);
  }

  if (!input.phone || input.phone.trim().length === 0) {
    throw new ValidationError('A phone number is required.', [
      { field: 'phone', message: 'Enter a phone number.' },
    ]);
  }

  if (input.openingBalanceMinor < 0) {
    throw new ValidationError('The opening balance cannot be negative.', [
      { field: 'openingBalanceMinor', message: 'Enter an opening balance of zero or more.' },
    ]);
  }

  return withTransaction(async (session) => {
    const [customer] = await CustomerModel.create(
      [
        {
          businessId: input.businessId,
          name: input.name.trim(),
          phone: input.phone.trim(),
          locale: input.locale ?? null,
          address: input.address?.trim() || null,
          notes: input.notes?.trim() || null,
          openingBalanceMinor: input.openingBalanceMinor,
          totalBilledMinor: 0,
          totalPaidMinor: 0,
          outstandingBalanceMinor: 0,
          isArchived: false,
          version: 1,
        },
      ],
      { session },
    );

    const customerId = String(customer._id);

    // An opening balance is a labelled opening posting. It creates no cash
    // movement and is excluded from period activity totals.
    if (input.openingBalanceMinor > 0) {
      await postCustomerLedgerEntry(
        {
          businessId: input.businessId,
          customerId,
          createdBy: input.createdBy,
          businessDate: input.businessDate,
          direction: 'debit',
          amountMinor: input.openingBalanceMinor,
          entryType: 'opening_balance',
          sourceType: 'opening_balance',
          sourceDocumentId: customerId,
          notes: 'Opening balance',
        },
        session,
      );
    }

    await recordAudit(
      {
        businessId: input.businessId,
        actorUserId: input.createdBy,
        action: 'customer.created',
        entityType: 'customer',
        entityId: customerId,
        after: { name: customer.name, openingBalanceMinor: input.openingBalanceMinor },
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
        counterpartyType: 'customer',
        counterpartyId: customerId,
        counterpartyName: customer.name,
        toPhone: customer.phone,
        counterpartyLocale: customer.locale ?? null,
        businessDate: input.businessDate,
        sourceType: 'customer',
      },
      session,
    );

    const stored = await CustomerModel.findById(customer._id)
      .session(session)
      .lean<CustomerRecord | null>();

    return toCustomerSummary(stored!);
  });
}

/**
 * Fields a customer update may change.
 *
 * The opening balance and the balance projection are never included: the
 * opening balance is a ledger posting and the balance only moves through a
 * sale, a payment or a return.
 */
export interface UpdateCustomerInput {
  businessId: string;
  createdBy: string;
  customerId: string;
  name?: string;
  phone?: string;
  /** The language this contact reads, used for their messages. */
  locale?: 'en' | 'bn' | null;
  address?: string | null;
  notes?: string | null;
  requestId?: string | null;
}

export async function updateCustomer(input: UpdateCustomerInput): Promise<CustomerSummary> {
  if (input.name !== undefined && input.name.trim().length === 0) {
    throw new ValidationError('A customer name is required.', [
      { field: 'name', message: 'Enter the customer name.' },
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

  const customer = await CustomerModel.findOneAndUpdate(
    { _id: input.customerId, businessId: input.businessId },
    { $set: update, $inc: { version: 1 } },
    { new: true },
  ).lean<CustomerRecord | null>();

  if (!customer) {
    throw new NotFoundError('Customer not found in this business.');
  }

  await recordAudit({
    businessId: input.businessId,
    actorUserId: input.createdBy,
    action: 'customer.updated',
    entityType: 'customer',
    entityId: input.customerId,
    after: update,
    requestId: input.requestId ?? null,
  });

  return toCustomerSummary(customer);
}

/**
 * Archive a customer.
 *
 * The customer is archived rather than deleted so that past sales and payments
 * keep referring to them. It can be restored later.
 */
export async function archiveCustomer(
  businessId: string,
  customerId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const customer = await CustomerModel.findOneAndUpdate(
    { _id: customerId, businessId },
    { $set: { isArchived: true }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!customer) {
    throw new NotFoundError('Customer not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'customer.archived',
    entityType: 'customer',
    entityId: customerId,
    after: { name: customer.name, isArchived: true },
    requestId: requestId ?? null,
  });
}

/** Restore an archived customer so they can be billed and paid again. */
export async function restoreCustomer(
  businessId: string,
  customerId: string,
  createdBy: string,
  requestId?: string | null,
): Promise<void> {
  const customer = await CustomerModel.findOneAndUpdate(
    { _id: customerId, businessId, isArchived: true },
    { $set: { isArchived: false }, $inc: { version: 1 } },
    { new: true },
  ).lean<{ name: string } | null>();

  if (!customer) {
    throw new NotFoundError('Customer not found in this business.');
  }

  await recordAudit({
    businessId,
    actorUserId: createdBy,
    action: 'customer.restored',
    entityType: 'customer',
    entityId: customerId,
    after: { name: customer.name, isArchived: false },
    requestId: requestId ?? null,
  });
}

export interface ListCustomersOptions {
  businessId: string;
  page: number;
  limit: number;
  search?: string;
  outstandingStatus?: 'has_due' | 'settled';
  sort?: 'name' | 'balance' | 'updatedAt';
  status?: 'active' | 'archived' | 'all';
}

export async function listCustomers(options: ListCustomersOptions): Promise<{
  items: CustomerSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}> {
  const filter: Record<string, unknown> = { businessId: options.businessId };

  // The list shows active customers by default; an archived customer stays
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

  const [customers, total] = await Promise.all([
    CustomerModel.find(filter)
      .sort(sortMap[options.sort ?? 'name'])
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean<CustomerRecord[]>(),
    CustomerModel.countDocuments(filter),
  ]);

  return {
    items: customers.map((customer) => toCustomerSummary(customer)),
    page: options.page,
    limit: options.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.limit)),
  };
}

export interface LedgerEntryView {
  id: string;
  businessDate: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  balanceAfterMinor: number;
  entryType: string;
  sourceType: string;
  sourceDocumentId: string;
  notes: string | null;
}

export interface CustomerLedgerView {
  customer: CustomerSummary;
  entries: LedgerEntryView[];
  page: number;
  total: number;
  totalPages: number;
}

export async function getCustomerLedger(
  businessId: string,
  customerId: string,
  options: { from?: BusinessDate; to?: BusinessDate; page?: number; limit?: number },
): Promise<CustomerLedgerView> {
  const customer = await CustomerModel.findOne({ _id: customerId, businessId }).lean<CustomerRecord | null>();

  if (!customer) {
    throw new NotFoundError('Customer not found in this business.');
  }

  const page = options.page ?? 1;
  const limit = options.limit ?? 25;

  const filter: Record<string, unknown> = { businessId, customerId };

  if (options.from && options.to) {
    const range = businessDateRange(options.from, options.to);
    filter.businessDate = { $gte: range.gte, $lt: range.lt };
  }

  const [entries, total] = await Promise.all([
    CustomerLedgerEntryModel.find(filter)
      .sort({ businessDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<
        Array<{
          _id: unknown;
          businessDate: Date;
          direction: 'debit' | 'credit';
          amountMinor: number;
          balanceAfterMinor: number;
          entryType: string;
          sourceType: string;
          sourceDocumentId: unknown;
          notes: string | null;
        }>
      >(),
    CustomerLedgerEntryModel.countDocuments(filter),
  ]);

  return {
    customer: toCustomerSummary(customer),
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

export interface CustomerSaleActivity {
  id: string;
  saleNumber: string;
  businessDate: string;
  paymentMode: 'cash' | 'partial' | 'credit';
  status: string;
  totalMinor: number;
  paidMinor: number;
  receivableMinor: number;
  notes: string | null;
}

/**
 * Every sale made to a customer, whatever the payment mode.
 *
 * The ledger only carries what the customer still owes, so a cash sale is
 * missing from it. This list is the full history of the account: a cash sale, a
 * part-paid sale and a credit sale all appear here.
 */
export async function getCustomerSaleActivity(
  businessId: string,
  customerId: string,
  options: { from?: BusinessDate; to?: BusinessDate; page?: number; limit?: number },
): Promise<{
  items: CustomerSaleActivity[];
  page: number;
  total: number;
  totalPages: number;
}> {
  const page = options.page ?? 1;
  const limit = options.limit ?? 25;

  const filter: Record<string, unknown> = { businessId, customerId };

  if (options.from && options.to) {
    const range = businessDateRange(options.from, options.to);
    filter.businessDate = { $gte: range.gte, $lt: range.lt };
  }

  const [sales, total] = await Promise.all([
    SaleModel.find(filter)
      .sort({ businessDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<
        Array<{
          _id: unknown;
          saleNumber: string;
          businessDate: Date;
          paymentMode: 'cash' | 'partial' | 'credit';
          status: string;
          totalMinor: number;
          paidMinor: number;
          receivableMinor: number;
          notes: string | null;
        }>
      >(),
    SaleModel.countDocuments(filter),
  ]);

  return {
    items: sales.map((sale) => ({
      id: String(sale._id),
      saleNumber: sale.saleNumber,
      businessDate: sale.businessDate.toISOString().slice(0, 10),
      paymentMode: sale.paymentMode,
      status: sale.status,
      totalMinor: sale.totalMinor,
      paidMinor: sale.paidMinor,
      receivableMinor: sale.receivableMinor,
      notes: sale.notes,
    })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export interface StatementView {
  customer: CustomerSummary;
  openingBalanceMinor: number;
  entries: LedgerEntryView[];
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  from: BusinessDate;
  to: BusinessDate;
}

/**
 * A printable account statement for a date range.
 *
 * The opening balance is shown separately from the period activity, and the
 * closing balance always reconciles with the ledger.
 */
export async function getCustomerStatement(
  businessId: string,
  customerId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<StatementView> {
  const customer = await CustomerModel.findOne({ _id: customerId, businessId }).lean<CustomerRecord | null>();

  if (!customer) {
    throw new NotFoundError('Customer not found in this business.');
  }

  const range = businessDateRange(from, to);

  const entries = await CustomerLedgerEntryModel.find({
    businessId,
    customerId,
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: 1, createdAt: 1 })
    .lean<
      Array<{
        _id: unknown;
        businessDate: Date;
        direction: 'debit' | 'credit';
        amountMinor: number;
        balanceAfterMinor: number;
        entryType: string;
        sourceType: string;
        sourceDocumentId: unknown;
        notes: string | null;
      }>
    >();

  // The balance carried into the period.
  const openingBalanceMinor =
    entries.length > 0
      ? entries[0].balanceAfterMinor - signedAmount(entries[0])
      : customer.outstandingBalanceMinor;

  const totalDebitMinor = entries
    .filter((entry) => entry.direction === 'debit')
    .reduce((total, entry) => total + entry.amountMinor, 0);

  const totalCreditMinor = entries
    .filter((entry) => entry.direction === 'credit')
    .reduce((total, entry) => total + entry.amountMinor, 0);

  return {
    customer: toCustomerSummary(customer),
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
    closingBalanceMinor: customer.outstandingBalanceMinor,
    from,
    to,
  };
}

function signedAmount(entry: { direction: 'debit' | 'credit'; amountMinor: number }): number {
  return entry.direction === 'debit' ? entry.amountMinor : -entry.amountMinor;
}

/** Convert a stored customer into the API shape. */
export function toCustomerSummary(customer: CustomerRecord): CustomerSummary {
  return {
    id: String(customer._id),
    name: customer.name,
    phone: customer.phone,
    locale: customer.locale ?? null,
    address: customer.address,
    notes: customer.notes,
    openingBalanceMinor: customer.openingBalanceMinor,
    totalBilledMinor: customer.totalBilledMinor,
    totalPaidMinor: customer.totalPaidMinor,
    outstandingBalanceMinor: customer.outstandingBalanceMinor,
    isArchived: customer.isArchived,
  };
}
