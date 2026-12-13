import 'server-only';

import type { ClientSession } from 'mongoose';

import { WhatsappMessageModel } from '@/server/db/models/whatsapp-message.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { normalizePhone } from '@/lib/phone';
import { getWhatsappProvider } from '@/server/whatsapp/provider';
import {
  renderAccountStatement,
  renderPaymentReceipt,
  renderPurchaseReceipt,
  renderSaleReceipt,
  renderWelcome,
  type AccountStatementFacts,
  type PaymentReceiptFacts,
  type PurchaseReceiptFacts,
  type SaleReceiptFacts,
  type StatementLine,
  type WelcomeFacts,
  type WhatsappMessageKind,
} from '@/server/services/whatsapp-templates';
import type { Locale } from '@/lib/format';

/**
 * WhatsApp notifications.
 *
 * A message is queued inside the transaction that caused it, so a message is
 * never lost because a transaction rolled back and never sent for an event
 * that did not happen. The delivery itself happens outside the transaction.
 */

export interface WhatsappSettings {
  enabled: boolean;
  locale: Locale;
  notifyOnSale: boolean;
  notifyOnPurchase: boolean;
  notifyOnWelcome: boolean;
  /** Send a message when a payment is received or made. */
  notifyOnPayment: boolean;
  /**
   * Send a message for every activity of an account.
   *
   * Off by default, because a busy account would produce a lot of messages.
   */
  notifyOnEveryActivity: boolean;
}

const DEFAULT_SETTINGS: WhatsappSettings = {
  enabled: false,
  locale: 'en',
  notifyOnSale: true,
  notifyOnPurchase: true,
  notifyOnWelcome: true,
  notifyOnPayment: true,
  notifyOnEveryActivity: false,
};

/** Read the WhatsApp settings of a business, falling back to the defaults. */
export async function getWhatsappSettings(
  businessId: string,
  session?: ClientSession,
): Promise<WhatsappSettings> {
  const business = await BusinessModel.findById(businessId)
    .session(session ?? null)
    .lean<{ settings?: { whatsapp?: Partial<WhatsappSettings> } } | null>();

  const stored = business?.settings?.whatsapp ?? {};

  return {
    enabled: stored.enabled ?? DEFAULT_SETTINGS.enabled,
    locale: stored.locale ?? DEFAULT_SETTINGS.locale,
    notifyOnSale: stored.notifyOnSale ?? DEFAULT_SETTINGS.notifyOnSale,
    notifyOnPurchase: stored.notifyOnPurchase ?? DEFAULT_SETTINGS.notifyOnPurchase,
    notifyOnWelcome: stored.notifyOnWelcome ?? DEFAULT_SETTINGS.notifyOnWelcome,
    notifyOnPayment: stored.notifyOnPayment ?? DEFAULT_SETTINGS.notifyOnPayment,
    notifyOnEveryActivity:
      stored.notifyOnEveryActivity ?? DEFAULT_SETTINGS.notifyOnEveryActivity,
  };
}

/**
 * Update the WhatsApp settings of a business.
 *
 * Only the settings named in the payload are changed; the rest keep their
 * current value.
 */
export async function updateWhatsappSettings(
  businessId: string,
  changes: Partial<WhatsappSettings>,
): Promise<WhatsappSettings> {
  const current = await getWhatsappSettings(businessId);

  const next: WhatsappSettings = {
    enabled: changes.enabled ?? current.enabled,
    locale: changes.locale ?? current.locale,
    notifyOnSale: changes.notifyOnSale ?? current.notifyOnSale,
    notifyOnPurchase: changes.notifyOnPurchase ?? current.notifyOnPurchase,
    notifyOnWelcome: changes.notifyOnWelcome ?? current.notifyOnWelcome,
    notifyOnPayment: changes.notifyOnPayment ?? current.notifyOnPayment,
    notifyOnEveryActivity: changes.notifyOnEveryActivity ?? current.notifyOnEveryActivity,
  };

  await BusinessModel.updateOne(
    { _id: businessId },
    { $set: { 'settings.whatsapp': next } },
  );

  return next;
}

interface QueueInput {
  businessId: string;
  kind: WhatsappMessageKind;
  counterpartyType: 'customer' | 'supplier';
  counterpartyId: string;
  counterpartyName: string;
  toPhone: string;
  locale: Locale;
  body: string;
  sourceType: string;
  sourceDocumentId: string;
  sourceDocumentNumber?: string | null;
  /** Why the message was skipped, when it was not queued. */
  skipReason?: string | null;
}

/**
 * Queue a message inside the current transaction.
 *
 * A message that cannot be addressed, or that the business has switched off,
 * is recorded as skipped rather than queued, so the log shows the truth.
 */
async function queueMessage(input: QueueInput, session?: ClientSession): Promise<string | null> {
  const toPhone = normalizePhone(input.toPhone);

  if (!toPhone) {
    const [skipped] = await WhatsappMessageModel.create(
      [
        {
          businessId: input.businessId,
          kind: input.kind,
          counterpartyType: input.counterpartyType,
          counterpartyId: input.counterpartyId,
          counterpartyName: input.counterpartyName,
          toPhone: input.toPhone,
          locale: input.locale,
          body: input.body,
          sourceType: input.sourceType,
          sourceDocumentId: input.sourceDocumentId,
          sourceDocumentNumber: input.sourceDocumentNumber ?? null,
          status: 'skipped',
          lastError: input.skipReason ?? 'The phone number could not be used.',
        },
      ],
      session ? { session } : undefined,
    );

    return String(skipped._id);
  }

  const [message] = await WhatsappMessageModel.create(
    [
      {
        businessId: input.businessId,
        kind: input.kind,
        counterpartyType: input.counterpartyType,
        counterpartyId: input.counterpartyId,
        counterpartyName: input.counterpartyName,
        toPhone,
        locale: input.locale,
        body: input.body,
        sourceType: input.sourceType,
        sourceDocumentId: input.sourceDocumentId,
        sourceDocumentNumber: input.sourceDocumentNumber ?? null,
        status: 'queued',
      },
    ],
    session ? { session } : undefined,
  );

  return String(message._id);
}

export interface QueueSaleReceiptInput {
  businessId: string;
  businessName: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  /** The language the customer reads, when it is known. */
  customerLocale?: Locale | null;
  saleId: string;
  saleNumber: string;
  businessDate: Date;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
}

/**
 * Queue the receipt for a sale.
 *
 * A sale without a customer is a walk-in sale and is not messaged.
 */
export async function queueSaleReceipt(
  input: QueueSaleReceiptInput,
  session?: ClientSession,
): Promise<string | null> {
  const settings = await getWhatsappSettings(input.businessId, session);

  if (!settings.enabled || !settings.notifyOnSale) {
    return null;
  }

  const locale = input.customerLocale ?? settings.locale;

  const facts: SaleReceiptFacts = {
    businessName: input.businessName,
    customerName: input.customerName,
    saleNumber: input.saleNumber,
    businessDate: input.businessDate.toISOString().slice(0, 10),
    totalMinor: input.totalMinor,
    paidMinor: input.paidMinor,
    outstandingMinor: input.outstandingMinor,
  };

  return queueMessage(
    {
      businessId: input.businessId,
      kind: 'sale_receipt',
      counterpartyType: 'customer',
      counterpartyId: input.customerId,
      counterpartyName: input.customerName,
      toPhone: input.customerPhone,
      locale,
      body: renderSaleReceipt(facts, locale),
      sourceType: 'sale',
      sourceDocumentId: input.saleId,
      sourceDocumentNumber: input.saleNumber,
    },
    session,
  );
}

export interface QueuePurchaseReceiptInput {
  businessId: string;
  businessName: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string;
  supplierLocale?: Locale | null;
  purchaseId: string;
  purchaseNumber: string;
  businessDate: Date;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
}

/** Queue the receipt for a purchase, with the payable when one remains. */
export async function queuePurchaseReceipt(
  input: QueuePurchaseReceiptInput,
  session?: ClientSession,
): Promise<string | null> {
  const settings = await getWhatsappSettings(input.businessId, session);

  if (!settings.enabled || !settings.notifyOnPurchase) {
    return null;
  }

  const locale = input.supplierLocale ?? settings.locale;

  const facts: PurchaseReceiptFacts = {
    businessName: input.businessName,
    supplierName: input.supplierName,
    purchaseNumber: input.purchaseNumber,
    businessDate: input.businessDate.toISOString().slice(0, 10),
    totalMinor: input.totalMinor,
    paidMinor: input.paidMinor,
    outstandingMinor: input.outstandingMinor,
  };

  return queueMessage(
    {
      businessId: input.businessId,
      kind: 'purchase_receipt',
      counterpartyType: 'supplier',
      counterpartyId: input.supplierId,
      counterpartyName: input.supplierName,
      toPhone: input.supplierPhone,
      locale,
      body: renderPurchaseReceipt(facts, locale),
      sourceType: 'purchase',
      sourceDocumentId: input.purchaseId,
      sourceDocumentNumber: input.purchaseNumber,
    },
    session,
  );
}

export interface QueueWelcomeInput {
  businessId: string;
  businessName: string;
  counterpartyType: 'customer' | 'supplier';
  counterpartyId: string;
  counterpartyName: string;
  toPhone: string;
  counterpartyLocale?: Locale | null;
  businessDate: Date;
  sourceType: 'customer' | 'supplier';
}

/** Queue the welcome message for a new customer or supplier account. */
export async function queueWelcome(
  input: QueueWelcomeInput,
  session?: ClientSession,
): Promise<string | null> {
  const settings = await getWhatsappSettings(input.businessId, session);

  if (!settings.enabled || !settings.notifyOnWelcome) {
    return null;
  }

  const locale = input.counterpartyLocale ?? settings.locale;

  const facts: WelcomeFacts = {
    businessName: input.businessName,
    contactName: input.counterpartyName,
    businessDate: input.businessDate.toISOString().slice(0, 10),
  };

  return queueMessage(
    {
      businessId: input.businessId,
      kind: 'welcome',
      counterpartyType: input.counterpartyType,
      counterpartyId: input.counterpartyId,
      counterpartyName: input.counterpartyName,
      toPhone: input.toPhone,
      locale,
      body: renderWelcome(facts, locale),
      sourceType: input.sourceType,
      sourceDocumentId: input.counterpartyId,
    },
    session,
  );
}

export interface QueuePaymentReceiptInput {
  businessId: string;
  /** The name of the business, shown at the top of the message. */
  businessName: string;
  counterpartyType: 'customer' | 'supplier';
  counterpartyId: string;
  counterpartyName: string;
  counterpartyPhone: string;
  counterpartyLocale: Locale | null;
  paymentId: string;
  paymentNumber: string;
  businessDate: Date;
  amountMinor: number;
  /** The balance left after this payment. */
  balanceMinor: number;
  /** True when the business received the money, false when it paid it out. */
  received: boolean;
}

/**
 * Queue the message for a payment.
 *
 * The message is written inside the same transaction as the payment, so a
 * payment that is never posted never produces a message.
 */
export async function queuePaymentReceipt(
  input: QueuePaymentReceiptInput,
  session?: ClientSession,
): Promise<void> {
  const settings = await getWhatsappSettings(input.businessId, session);

  if (!settings.enabled || !settings.notifyOnPayment) {
    return;
  }

  const phone = normalizePhone(input.counterpartyPhone);

  if (!phone) {
    return;
  }

  const locale = input.counterpartyLocale ?? settings.locale;

  const facts: PaymentReceiptFacts = {
    businessName: input.businessName,
    counterpartyName: input.counterpartyName,
    paymentNumber: input.paymentNumber,
    businessDate: input.businessDate.toISOString().slice(0, 10),
    amountMinor: input.amountMinor,
    balanceMinor: input.balanceMinor,
    received: input.received,
  };

  await queueMessage(
    {
      businessId: input.businessId,
      kind: 'payment_receipt',
      counterpartyType: input.counterpartyType,
      counterpartyId: input.counterpartyId,
      counterpartyName: input.counterpartyName,
      toPhone: phone,
      locale,
      body: renderPaymentReceipt(facts, locale),
      sourceType: input.received ? 'customer_payment' : 'supplier_payment',
      sourceDocumentId: input.paymentId,
    },
    session,
  );
}

export interface QueueAccountStatementInput {
  businessId: string;
  counterpartyType: 'customer' | 'supplier';
  counterpartyId: string;
  counterpartyName: string;
  counterpartyPhone: string;
  counterpartyLocale: Locale | null;
  businessName: string;
  from: string;
  to: string;
  openingBalanceMinor: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  lines: StatementLine[];
}

export type QueueAccountActivityInput = QueueAccountStatementInput;

/**
 * Queue the full account activity for a customer or a supplier.
 *
 * This is the message a merchant shares by hand. It is always queued, even
 * when the automatic notifications are switched off, because the merchant
 * asked for it.
 */
export async function queueAccountStatement(
  input: QueueAccountStatementInput,
  session?: ClientSession,
): Promise<string | null> {
  const settings = await getWhatsappSettings(input.businessId, session);

  const phone = normalizePhone(input.counterpartyPhone);

  if (!phone) {
    return null;
  }

  const locale = input.counterpartyLocale ?? settings.locale;

  const facts: AccountStatementFacts = {
    businessName: input.businessName,
    counterpartyName: input.counterpartyName,
    isCustomer: input.counterpartyType === 'customer',
    from: input.from,
    to: input.to,
    openingBalanceMinor: input.openingBalanceMinor,
    totalDebitMinor: input.totalDebitMinor,
    totalCreditMinor: input.totalCreditMinor,
    closingBalanceMinor: input.closingBalanceMinor,
    lines: input.lines,
  };

  return queueMessage(
    {
      businessId: input.businessId,
      kind: 'account_statement',
      counterpartyType: input.counterpartyType,
      counterpartyId: input.counterpartyId,
      counterpartyName: input.counterpartyName,
      toPhone: phone,
      locale,
      body: renderAccountStatement(facts, locale),
      sourceType: 'account_statement',
      sourceDocumentId: input.counterpartyId,
    },
    session,
  );
}

/**
 * Queue the account activity of a contact after a transaction.
 *
 * This runs only when the merchant asked for every activity to be reported.
 * The statement covers the activity of the day of the transaction, so the
 * message shows what changed without repeating the whole history.
 */
export async function queueAccountActivity(
  input: QueueAccountActivityInput,
  session?: ClientSession,
): Promise<string | null> {
  const settings = await getWhatsappSettings(input.businessId, session);

  if (!settings.enabled || !settings.notifyOnEveryActivity) {
    return null;
  }

  return queueAccountStatement(
    {
      businessId: input.businessId,
      counterpartyType: input.counterpartyType,
      counterpartyId: input.counterpartyId,
      counterpartyName: input.counterpartyName,
      counterpartyPhone: input.counterpartyPhone,
      counterpartyLocale: input.counterpartyLocale,
      businessName: input.businessName,
      from: input.from,
      to: input.to,
      openingBalanceMinor: input.openingBalanceMinor,
      totalDebitMinor: input.totalDebitMinor,
      totalCreditMinor: input.totalCreditMinor,
      closingBalanceMinor: input.closingBalanceMinor,
      lines: input.lines,
    },
    session,
  );
}

export interface WhatsappMessageView {
  id: string;
  kind: WhatsappMessageKind;
  counterpartyType: 'customer' | 'supplier';
  /** The id of the customer or the supplier the message is about. */
  counterpartyId: string;
  counterpartyName: string;
  toPhone: string;
  locale: Locale;
  body: string;
  sourceType: string;
  sourceDocumentNumber: string | null;
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'skipped';
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface ListWhatsappMessagesOptions {
  businessId: string;
  page: number;
  limit: number;
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'skipped' | 'all';
  kind?: WhatsappMessageKind;
}

/**
 * List the WhatsApp messages of a business, newest first.
 *
 * The business scope is part of the query, so a message from another shop is
 * never returned.
 */
export async function listWhatsappMessages(
  options: ListWhatsappMessagesOptions,
): Promise<{ items: WhatsappMessageView[]; page: number; limit: number; total: number }> {
  const filter: Record<string, unknown> = { businessId: options.businessId };

  if (options.status !== 'all') {
    filter.status = options.status;
  }

  if (options.kind) {
    filter.kind = options.kind;
  }

  const [rows, total] = await Promise.all([
    WhatsappMessageModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean<
        Array<{
          _id: unknown;
          kind: WhatsappMessageKind;
          counterpartyType: 'customer' | 'supplier';
          counterpartyId: unknown;
          counterpartyName: string;
          toPhone: string;
          locale: Locale;
          body: string;
          sourceType: string;
          sourceDocumentNumber: string | null;
          status: 'queued' | 'sent' | 'delivered' | 'failed' | 'skipped';
          attempts: number;
          lastError: string | null;
          sentAt: Date | null;
          createdAt: Date;
        }>
      >(),
    WhatsappMessageModel.countDocuments(filter),
  ]);

  return {
    items: rows.map((row) => ({
      id: String(row._id),
      kind: row.kind,
      counterpartyType: row.counterpartyType,
      counterpartyId: String(row.counterpartyId),
      counterpartyName: row.counterpartyName,
      toPhone: row.toPhone,
      locale: row.locale,
      body: row.body,
      sourceType: row.sourceType,
      sourceDocumentNumber: row.sourceDocumentNumber ?? null,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError ?? null,
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    })),
    page: options.page,
    limit: options.limit,
    total,
  };
}

/**
 * Retry a message that failed.
 *
 * The message is looked up within the business, so a merchant cannot retry a
 * message belonging to another shop.
 */
export async function retryWhatsappMessage(
  businessId: string,
  messageId: string,
): Promise<{ messageId: string; status: 'sent' | 'failed' | 'skipped'; error?: string | null }> {
  const message = await WhatsappMessageModel.findOne({ _id: messageId, businessId })
    .lean<{ _id: unknown } | null>();

  if (!message) {
    return { messageId, status: 'skipped', error: 'The message was not found in this business.' };
  }

  return deliverMessage(messageId);
}

export interface DeliverResult {
  messageId: string;
  status: 'sent' | 'failed' | 'skipped';
  error?: string | null;
}

/**
 * Attempt delivery of a queued message.
 *
 * Delivery never throws: a failed message is recorded and can be retried.
 */
export async function deliverMessage(messageId: string): Promise<DeliverResult> {
  const message = await WhatsappMessageModel.findById(messageId).lean<{
    _id: unknown;
    businessId: unknown;
    toPhone: string;
    body: string;
    status: string;
    attempts: number;
    sourceType: string;
    sourceDocumentId: unknown;
    kind: string;
  } | null>();

  if (!message) {
    return { messageId, status: 'skipped', error: 'The message no longer exists.' };
  }

  if (message.status === 'skipped') {
    return { messageId, status: 'skipped', error: 'The message was skipped when it was queued.' };
  }

  const provider = getWhatsappProvider();

  if (!provider.isConfigured()) {
    await WhatsappMessageModel.updateOne(
      { _id: message._id },
      { $set: { lastError: 'No WhatsApp provider is configured.' }, $inc: { attempts: 1 } },
    );

    return { messageId, status: 'failed', error: 'No WhatsApp provider is configured.' };
  }

  try {
    const result = await provider.send({
      to: message.toPhone,
      body: message.body,
      reference: `${message.sourceType}:${String(message.sourceDocumentId)}:${message.kind}`,
      kind: message.kind,
    });

    if (result.ok) {
      await WhatsappMessageModel.updateOne(
        { _id: message._id },
        {
          $set: {
            status: 'sent',
            sentAt: new Date(),
            providerMessageId: result.providerMessageId ?? null,
            lastError: null,
            claimedAt: null,
          },
          $inc: { attempts: 1 },
        },
      );

      return { messageId, status: 'sent' };
    }

    await WhatsappMessageModel.updateOne(
      { _id: message._id },
      {
        $set: {
          status: 'failed',
          lastError: result.error ?? 'The message could not be sent.',
          claimedAt: null,
        },
        $inc: { attempts: 1 },
      },
    );

    return { messageId, status: 'failed', error: result.error ?? 'The message could not be sent.' };
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : 'The message could not be sent.';

    await WhatsappMessageModel.updateOne(
      { _id: message._id },
      { $set: { status: 'failed', lastError: reason }, $inc: { attempts: 1 } },
    );

    return { messageId, status: 'failed', error: reason };
  }
}
