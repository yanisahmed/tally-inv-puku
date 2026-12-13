import 'server-only';

import type { ClientSession } from 'mongoose';

import { BusinessModel } from '@/server/db/models/business.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { CustomerLedgerEntryModel } from '@/server/db/models/customer-ledger-entry.model';
import { SupplierLedgerEntryModel } from '@/server/db/models/supplier-ledger-entry.model';
import { NotFoundError, ValidationError } from '@/server/errors';
import { getCustomerStatement } from '@/server/services/customer-service';
import { getSupplierStatement } from '@/server/services/supplier-service';
import {
  queueAccountActivity,
  queueAccountStatement,
} from '@/server/services/whatsapp-notification-service';
import type { StatementLine, WhatsappMessageKind } from '@/server/services/whatsapp-templates';
import { businessDateRange, type BusinessDate } from '@/lib/dates';

/**
 * Account statement sharing.
 *
 * A merchant can share the full account activity of a customer or a supplier
 * by hand. The same statement is used by the automatic notifications, so the
 * shared message always matches what is on screen.
 */

export type AccountCounterpartyType = 'customer' | 'supplier';

export interface ShareAccountStatementInput {
  businessId: string;
  counterpartyType: AccountCounterpartyType;
  counterpartyId: string;
  from: BusinessDate;
  to: BusinessDate;
}

export interface ShareAccountStatementResult {
  counterpartyId: string;
  counterpartyName: string;
  /** The message that was queued, or null when nothing could be sent. */
  messageId: string | null;
  /** Why no message was queued, when one was not. */
  reason: 'queued' | 'no_phone' | 'disabled';
  lineCount: number;
}

/**
 * The activity of an account, as the lines of a statement message.
 *
 * A customer entry that adds to what the customer owes is a debit; an entry
 * that takes it off is a credit. A supplier is the other way around, because
 * a payable grows when the business buys and shrinks when it pays.
 */
function toStatementLines(
  entries: Array<{
    businessDate: string;
    direction: 'debit' | 'credit';
    amountMinor: number;
    balanceAfterMinor: number;
    notes: string | null;
    entryType: string;
  }>,
  counterpartyType: AccountCounterpartyType,
): StatementLine[] {
  return entries.map((entry) => {
    // The ledger direction is written from the point of view of the business.
    // A customer debit means the customer owes more, a supplier credit means
    // the business owes the supplier more.
    const addsToOwed =
      counterpartyType === 'customer' ? entry.direction === 'debit' : entry.direction === 'credit';

    return {
      businessDate: entry.businessDate,
      description: entry.notes ?? entry.entryType,
      debitMinor: addsToOwed ? entry.amountMinor : 0,
      creditMinor: addsToOwed ? 0 : entry.amountMinor,
      balanceAfterMinor: entry.balanceAfterMinor,
    };
  });
}

/**
 * Queue the account statement of a customer or a supplier for WhatsApp.
 *
 * The message is queued even when the automatic notifications are off, because
 * the merchant asked for this one by hand.
 */
export async function shareAccountStatement(
  input: ShareAccountStatementInput,
): Promise<ShareAccountStatementResult> {
  const statement =
    input.counterpartyType === 'customer'
      ? await getCustomerStatement(
          input.businessId,
          input.counterpartyId,
          input.from,
          input.to,
        )
      : await getSupplierStatement(
          input.businessId,
          input.counterpartyId,
          input.from,
          input.to,
        );

  const counterparty =
    input.counterpartyType === 'customer'
      ? await CustomerModel.findOne({ _id: input.counterpartyId, businessId: input.businessId })
          .lean<{ name: string; phone: string; locale: 'en' | 'bn' | null } | null>()
      : await SupplierModel.findOne({ _id: input.counterpartyId, businessId: input.businessId })
          .lean<{ name: string; phone: string; locale: 'en' | 'bn' | null } | null>();

  if (!counterparty) {
    throw new NotFoundError(
      input.counterpartyType === 'customer'
        ? 'Customer not found in this business.'
        : 'Supplier not found in this business.',
    );
  }

  const businessName = await BusinessModel.findById(input.businessId)
    .select('name')
    .lean<{ name: string } | null>();

  const lines = toStatementLines(statement.entries, input.counterpartyType);

  const queued = await queueAccountStatement({
    businessId: input.businessId,
    counterpartyType: input.counterpartyType,
    counterpartyId: input.counterpartyId,
    counterpartyName: counterparty.name,
    counterpartyPhone: counterparty.phone,
    counterpartyLocale: counterparty.locale ?? null,
    businessName: businessName?.name ?? 'Business',
    from: input.from,
    to: input.to,
    openingBalanceMinor: statement.openingBalanceMinor,
    totalDebitMinor: statement.totalDebitMinor,
    totalCreditMinor: statement.totalCreditMinor,
    closingBalanceMinor: statement.closingBalanceMinor,
    lines,
  });

  return {
    counterpartyId: input.counterpartyId,
    counterpartyName: counterparty.name,
    messageId: queued,
    reason: queued ? 'queued' : 'no_phone',
    lineCount: lines.length,
  };
}

/**
 * The activity of an account as plain lines, without sending anything.
 *
 * The automatic activity notification uses this, so the message a customer
 * gets automatically is the same one the merchant can share by hand.
 */
export async function buildAccountStatementLines(
  businessId: string,
  counterpartyType: AccountCounterpartyType,
  counterpartyId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<{
  counterpartyName: string;
  counterpartyPhone: string;
  counterpartyLocale: 'en' | 'bn' | null;
  businessName: string;
  openingBalanceMinor: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  lines: StatementLine[];
}> {
  const statement =
    counterpartyType === 'customer'
      ? await getCustomerStatement(businessId, counterpartyId, from, to)
      : await getSupplierStatement(businessId, counterpartyId, from, to);

  const counterparty =
    counterpartyType === 'customer'
      ? await CustomerModel.findOne({ _id: counterpartyId, businessId })
          .lean<{ name: string; phone: string; locale: 'en' | 'bn' | null } | null>()
      : await SupplierModel.findOne({ _id: counterpartyId, businessId })
          .lean<{ name: string; phone: string; locale: 'en' | 'bn' | null } | null>();

  if (!counterparty) {
    throw new NotFoundError('The account was not found in this business.');
  }

  const businessName = await BusinessModel.findById(businessId)
    .select('name')
    .lean<{ name: string } | null>();

  return {
    counterpartyName: counterparty.name,
    counterpartyPhone: counterparty.phone,
    counterpartyLocale: counterparty.locale ?? null,
    businessName: businessName?.name ?? 'Business',
    openingBalanceMinor: statement.openingBalanceMinor,
    totalDebitMinor: statement.totalDebitMinor,
    totalCreditMinor: statement.totalCreditMinor,
    closingBalanceMinor: statement.closingBalanceMinor,
    lines: toStatementLines(statement.entries, counterpartyType),
  };
}

/** The message kinds that report account activity. */
export const ACCOUNT_ACTIVITY_MESSAGE_KINDS: WhatsappMessageKind[] = ['account_statement'];

/**
 * The default range of a shared statement.
 *
 * A statement that covers everything the merchant has not read yet is more
 * useful than a window they have to pick.
 */
export function defaultStatementRange(today: Date): { from: BusinessDate; to: BusinessDate } {
  const to = today.toISOString().slice(0, 10) as BusinessDate;
  const from = new Date(today);
  from.setDate(from.getDate() - 30);
  const fromDate = from.toISOString().slice(0, 10) as BusinessDate;

  return { from: fromDate, to };
}

/** Check that a range is usable before it reaches the ledger query. */
export function assertStatementRange(from: BusinessDate, to: BusinessDate): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new ValidationError('The statement range must use YYYY-MM-DD dates.', [
      { field: 'from', message: 'Enter a valid start date.' },
      { field: 'to', message: 'Enter a valid end date.' },
    ]);
  }

  if (from > to) {
    throw new ValidationError('The start date must not be after the end date.', [
      { field: 'from', message: 'The start date must not be after the end date.' },
    ]);
  }

  // The helper is used to keep the range valid for the ledger query.
  businessDateRange(from, to);
}

/**
 * The ledger entries of one day for an account.
 *
 * The automatic statement covers the day of the transaction, so the message
 * shows what changed without repeating the whole history.
 */
async function readDayEntries(
  businessId: string,
  counterpartyType: AccountCounterpartyType,
  counterpartyId: string,
  businessDate: Date,
  session?: ClientSession,
): Promise<
  Array<{
    businessDate: Date;
    direction: 'debit' | 'credit';
    amountMinor: number;
    balanceAfterMinor: number;
    entryType: string;
    notes: string | null;
  }>
> {
  const day = businessDate.toISOString().slice(0, 10);
  const range = businessDateRange(day as BusinessDate, day as BusinessDate);
  const filter = {
    businessId,
    [counterpartyType === 'customer' ? 'customerId' : 'supplierId']: counterpartyId,
    businessDate: { $gte: range.gte, $lt: range.lt },
  };

  const query =
    counterpartyType === 'customer'
      ? CustomerLedgerEntryModel.find(filter)
      : SupplierLedgerEntryModel.find(filter);

  if (session) {
    query.session(session);
  }

  return query
    .sort({ businessDate: 1, createdAt: 1 })
    .lean<Array<{
      businessDate: Date;
      direction: 'debit' | 'credit';
      amountMinor: number;
      balanceAfterMinor: number;
      entryType: string;
      notes: string | null;
    }>>();
}

/**
 * Queue the account activity of a customer after a sale.
 *
 * The message is queued inside the same transaction as the sale, so a
 * statement never describes a sale that was not committed.
 */
export async function queueCustomerActivityAfterSale(
  input: {
    businessId: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerLocale: 'en' | 'bn' | null;
    businessName: string;
    businessDate: Date;
    balanceAfterMinor: number;
  },
  session?: ClientSession,
): Promise<string | null> {
  return queueActivityForDay(
    {
      businessId: input.businessId,
      counterpartyType: 'customer',
      counterpartyId: input.customerId,
      counterpartyName: input.customerName,
      counterpartyPhone: input.customerPhone,
      counterpartyLocale: input.customerLocale,
      businessName: input.businessName,
      businessDate: input.businessDate,
      balanceAfterMinor: input.balanceAfterMinor,
    },
    session,
  );
}

/**
 * Queue the account activity of a supplier after a purchase.
 *
 * The message is queued inside the same transaction as the purchase, so a
 * statement never describes a purchase that was not committed.
 */
export async function queueSupplierActivityAfterPurchase(
  input: {
    businessId: string;
    supplierId: string;
    supplierName: string;
    supplierPhone: string;
    supplierLocale: 'en' | 'bn' | null;
    businessName: string;
    businessDate: Date;
    balanceAfterMinor: number;
  },
  session?: ClientSession,
): Promise<string | null> {
  return queueActivityForDay(
    {
      businessId: input.businessId,
      counterpartyType: 'supplier',
      counterpartyId: input.supplierId,
      counterpartyName: input.supplierName,
      counterpartyPhone: input.supplierPhone,
      counterpartyLocale: input.supplierLocale,
      businessName: input.businessName,
      businessDate: input.businessDate,
      balanceAfterMinor: input.balanceAfterMinor,
    },
    session,
  );
}

/**
 * Queue the account activity of a customer after a payment.
 *
 * The message is queued inside the same transaction as the payment, so a
 * statement never describes a payment that was not committed.
 */
export async function queueCustomerActivityAfterPayment(
  input: {
    businessId: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    customerLocale: 'en' | 'bn' | null;
    businessName: string;
    businessDate: Date;
    balanceAfterMinor: number;
  },
  session?: ClientSession,
): Promise<string | null> {
  return queueActivityForDay(
    {
      businessId: input.businessId,
      counterpartyType: 'customer',
      counterpartyId: input.customerId,
      counterpartyName: input.customerName,
      counterpartyPhone: input.customerPhone,
      counterpartyLocale: input.customerLocale,
      businessName: input.businessName,
      businessDate: input.businessDate,
      balanceAfterMinor: input.balanceAfterMinor,
    },
    session,
  );
}

/**
 * Queue the account activity of a supplier after a payment.
 *
 * The message is queued inside the same transaction as the payment, so a
 * statement never describes a payment that was not committed.
 */
export async function queueSupplierActivityAfterPayment(
  input: {
    businessId: string;
    supplierId: string;
    supplierName: string;
    supplierPhone: string;
    supplierLocale: 'en' | 'bn' | null;
    businessName: string;
    businessDate: Date;
    balanceAfterMinor: number;
  },
  session?: ClientSession,
): Promise<string | null> {
  return queueActivityForDay(
    {
      businessId: input.businessId,
      counterpartyType: 'supplier',
      counterpartyId: input.supplierId,
      counterpartyName: input.supplierName,
      counterpartyPhone: input.supplierPhone,
      counterpartyLocale: input.supplierLocale,
      businessName: input.businessName,
      businessDate: input.businessDate,
      balanceAfterMinor: input.balanceAfterMinor,
    },
    session,
  );
}

/**
 * Queue the account activity of a contact for one day.
 *
 * The statement covers the day of the transaction, so the message shows what
 * changed without repeating the whole history.
 */
async function queueActivityForDay(
  input: {
    businessId: string;
    counterpartyType: AccountCounterpartyType;
    counterpartyId: string;
    counterpartyName: string;
    counterpartyPhone: string;
    counterpartyLocale: 'en' | 'bn' | null;
    businessName: string;
    businessDate: Date;
    balanceAfterMinor: number;
  },
  session?: ClientSession,
): Promise<string | null> {
  const entries = await readDayEntries(
    input.businessId,
    input.counterpartyType,
    input.counterpartyId,
    input.businessDate,
    session,
  );

  if (entries.length === 0) {
    return null;
  }

  const day = input.businessDate.toISOString().slice(0, 10);
  const first = entries[0];
  const openingBalanceMinor =
    first.balanceAfterMinor -
    (first.direction === (input.counterpartyType === 'customer' ? 'debit' : 'credit')
      ? first.amountMinor
      : -first.amountMinor);

  return queueAccountActivity(
    {
      businessId: input.businessId,
      counterpartyType: input.counterpartyType,
      counterpartyId: input.counterpartyId,
      counterpartyName: input.counterpartyName,
      counterpartyPhone: input.counterpartyPhone,
      counterpartyLocale: input.counterpartyLocale,
      businessName: input.businessName,
      from: day,
      to: day,
      openingBalanceMinor,
      totalDebitMinor: entries
        .filter((entry) => entry.direction === 'debit')
        .reduce((total, entry) => total + entry.amountMinor, 0),
      totalCreditMinor: entries
        .filter((entry) => entry.direction === 'credit')
        .reduce((total, entry) => total + entry.amountMinor, 0),
      closingBalanceMinor: input.balanceAfterMinor,
      lines: toStatementLines(
        entries.map((entry) => ({
          businessDate: day,
          direction: entry.direction,
          amountMinor: entry.amountMinor,
          balanceAfterMinor: entry.balanceAfterMinor,
          notes: entry.notes,
          entryType: entry.entryType,
        })),
        input.counterpartyType,
      ),
    },
    session,
  );
}
