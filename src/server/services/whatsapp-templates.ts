import { formatMoney, type Locale } from '@/lib/format';

/**
 * WhatsApp message templates.
 *
 * Each message is rendered from a small set of facts. The language is chosen
 * per recipient: a contact may carry their own language, otherwise the
 * business default is used.
 *
 * Money is formatted from integer poisha so the message shows the same amount
 * as the screen.
 */

export type WhatsappMessageKind =
  | 'sale_receipt'
  | 'purchase_receipt'
  | 'welcome'
  | 'payment_receipt'
  | 'account_statement';

export interface SaleReceiptFacts {
  businessName: string;
  customerName: string;
  saleNumber: string;
  businessDate: string;
  totalMinor: number;
  paidMinor: number;
  /** The balance the customer owes after this sale. */
  outstandingMinor: number;
}

export interface PurchaseReceiptFacts {
  businessName: string;
  supplierName: string;
  purchaseNumber: string;
  businessDate: string;
  totalMinor: number;
  paidMinor: number;
  /** The amount the business owes the supplier after this purchase. */
  outstandingMinor: number;
}

export interface WelcomeFacts {
  businessName: string;
  contactName: string;
  businessDate: string;
}

export interface PaymentReceiptFacts {
  businessName: string;
  counterpartyName: string;
  paymentNumber: string;
  businessDate: string;
  amountMinor: number;
  /** The balance left after this payment. */
  balanceMinor: number;
  /** True when the business received the money, false when it paid it out. */
  received: boolean;
}

/** One line of an account statement. */
export interface StatementLine {
  businessDate: string;
  description: string;
  /** The amount added to what the counterparty owes. */
  debitMinor: number;
  /** The amount taken off what the counterparty owes. */
  creditMinor: number;
  balanceAfterMinor: number;
}

export interface AccountStatementFacts {
  businessName: string;
  counterpartyName: string;
  /** True when the statement is for a customer, false for a supplier. */
  isCustomer: boolean;
  from: string;
  to: string;
  openingBalanceMinor: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  lines: StatementLine[];
}

interface TemplateSet {
  greeting: (name: string, businessName: string) => string;
  saleReceipt: (facts: SaleReceiptFacts) => string[];
  purchaseReceipt: (facts: PurchaseReceiptFacts) => string[];
  welcome: (facts: WelcomeFacts) => string[];
  paymentReceipt: (facts: PaymentReceiptFacts) => string[];
  statementHeading: (facts: AccountStatementFacts) => string[];
  statementLine: (line: StatementLine) => string;
  invoiceLabel: string;
  dateLabel: string;
  totalLabel: string;
  paidLabel: string;
  outstandingLabel: string;
  balanceLabel: string;
  paymentLabel: string;
  statementLabel: string;
  fromLabel: string;
  toLabel: string;
  openingBalanceLabel: string;
  closingBalanceLabel: string;
  thanks: string;
}

const EN: TemplateSet = {
  greeting: (name, businessName) => `Dear ${name}, here is your update from ${businessName}.`,
  saleReceipt: (facts) => [
    `Sale ${facts.saleNumber}`,
    `Date: ${facts.businessDate}`,
    `Total: ${formatMoney(facts.totalMinor, 'en')}`,
    `Paid: ${formatMoney(facts.paidMinor, 'en')}`,
  ],
  purchaseReceipt: (facts) => [
    `Purchase ${facts.purchaseNumber}`,
    `Date: ${facts.businessDate}`,
    `Total: ${formatMoney(facts.totalMinor, 'en')}`,
    `Paid: ${formatMoney(facts.paidMinor, 'en')}`,
  ],
  welcome: (facts) => [
    `Welcome to ${facts.businessName}.`,
    `We have saved your account on ${facts.businessDate}.`,
  ],
  paymentReceipt: (facts) => [
    facts.received ? `Payment received ${facts.paymentNumber}` : `Payment made ${facts.paymentNumber}`,
    `Date: ${facts.businessDate}`,
    `Amount: ${formatMoney(facts.amountMinor, 'en')}`,
    `Balance: ${formatMoney(facts.balanceMinor, 'en')}`,
  ],
  statementHeading: (facts) => [
    `Account statement ${facts.from} to ${facts.to}`,
    `Opening balance: ${formatMoney(facts.openingBalanceMinor, 'en')}`,
    `Total charged: ${formatMoney(facts.totalDebitMinor, 'en')}`,
    `Total paid: ${formatMoney(facts.totalCreditMinor, 'en')}`,
    `Closing balance: ${formatMoney(facts.closingBalanceMinor, 'en')}`,
  ],
  statementLine: (line) =>
    `${line.businessDate} · ${line.description} · ${formatMoney(
      line.debitMinor > 0 ? line.debitMinor : line.creditMinor,
      'en',
    )}${line.debitMinor > 0 ? ' due' : ' paid'} · balance ${formatMoney(line.balanceAfterMinor, 'en')}`,
  invoiceLabel: 'Invoice',
  dateLabel: 'Date',
  totalLabel: 'Total',
  paidLabel: 'Paid',
  outstandingLabel: 'Outstanding',
  balanceLabel: 'Balance',
  paymentLabel: 'Payment',
  statementLabel: 'Statement',
  fromLabel: 'From',
  toLabel: 'To',
  openingBalanceLabel: 'Opening balance',
  closingBalanceLabel: 'Closing balance',
  thanks: 'Thank you for your business.',
};

const BN: TemplateSet = {
  greeting: (name, businessName) => `প্রিয় ${name}, ${businessName} থেকে আপনার হিসাবের খবর।`,
  saleReceipt: (facts) => [
    `বিক্রি ${facts.saleNumber}`,
    `তারিখ: ${facts.businessDate}`,
    `মোট: ${formatMoney(facts.totalMinor, 'bn')}`,
    `পরিশোধ: ${formatMoney(facts.paidMinor, 'bn')}`,
  ],
  purchaseReceipt: (facts) => [
    `ক্রয় ${facts.purchaseNumber}`,
    `তারিখ: ${facts.businessDate}`,
    `মোট: ${formatMoney(facts.totalMinor, 'bn')}`,
    `পরিশোধ: ${formatMoney(facts.paidMinor, 'bn')}`,
  ],
  welcome: (facts) => [
    `${facts.businessName}-এ স্বাগতম।`,
    `আপনার অ্যাকাউন্ট ${facts.businessDate} তারিখে সংরক্ষণ করা হয়েছে।`,
  ],
  paymentReceipt: (facts) => [
    facts.received ? `প্রাপ্ত পরিশোধ ${facts.paymentNumber}` : `পরিশোধ ${facts.paymentNumber}`,
    `তারিখ: ${facts.businessDate}`,
    `পরিমাণ: ${formatMoney(facts.amountMinor, 'bn')}`,
    `ব্যালেন্স: ${formatMoney(facts.balanceMinor, 'bn')}`,
  ],
  statementHeading: (facts) => [
    `${facts.from} থেকে ${facts.to} পর্যন্ত হিসাব`,
    `শুরুর ব্যালেন্স: ${formatMoney(facts.openingBalanceMinor, 'bn')}`,
    `মোট বিল: ${formatMoney(facts.totalDebitMinor, 'bn')}`,
    `মোট পরিশোধ: ${formatMoney(facts.totalCreditMinor, 'bn')}`,
    `শেষের ব্যালেন্স: ${formatMoney(facts.closingBalanceMinor, 'bn')}`,
  ],
  statementLine: (line) =>
    `${line.businessDate} · ${line.description} · ${formatMoney(
      line.debitMinor > 0 ? line.debitMinor : line.creditMinor,
      'bn',
    )}${line.debitMinor > 0 ? ' বাকি' : ' পরিশোধ'} · ব্যালেন্স ${formatMoney(line.balanceAfterMinor, 'bn')}`,
  invoiceLabel: 'বিল',
  dateLabel: 'তারিখ',
  totalLabel: 'মোট',
  paidLabel: 'পরিশোধ',
  outstandingLabel: 'বাকি',
  balanceLabel: 'ব্যালেন্স',
  paymentLabel: 'পরিশোধ',
  statementLabel: 'হিসাব',
  fromLabel: 'শুরু',
  toLabel: 'শেষ',
  openingBalanceLabel: 'শুরুর ব্যালেন্স',
  closingBalanceLabel: 'শেষের ব্যালেন্স',
  thanks: 'আপনার সহযোগিতার জন্য ধন্যবাদ।',
};

const TEMPLATES: Record<Locale, TemplateSet> = { en: EN, bn: BN };

/** Pick the template set for a locale, falling back to English. */
function setFor(locale: Locale): TemplateSet {
  return TEMPLATES[locale] ?? EN;
}

/**
 * Render the message for a sale.
 *
 * The outstanding line appears only when money is actually owed, so a settled
 * sale reads as a plain receipt.
 */
export function renderSaleReceipt(facts: SaleReceiptFacts, locale: Locale): string {
  const templates = setFor(locale);
  const lines = [
    templates.greeting(facts.customerName, facts.businessName),
    '',
    ...templates.saleReceipt(facts),
  ];

  if (facts.outstandingMinor > 0) {
    lines.push(`${templates.outstandingLabel}: ${formatMoney(facts.outstandingMinor, locale)}`);
  }

  lines.push('', templates.thanks);

  return lines.join('\n');
}

/** Render the message for a purchase, with the payable when one remains. */
export function renderPurchaseReceipt(facts: PurchaseReceiptFacts, locale: Locale): string {
  const templates = setFor(locale);
  const lines = [
    templates.greeting(facts.supplierName, facts.businessName),
    '',
    ...templates.purchaseReceipt(facts),
  ];

  if (facts.outstandingMinor > 0) {
    lines.push(`${templates.outstandingLabel}: ${formatMoney(facts.outstandingMinor, locale)}`);
  }

  lines.push('', templates.thanks);

  return lines.join('\n');
}

/** Render the welcome message for a new customer or supplier account. */
export function renderWelcome(facts: WelcomeFacts, locale: Locale): string {
  const templates = setFor(locale);

  return [
    templates.greeting(facts.contactName, facts.businessName),
    '',
    ...templates.welcome(facts),
    '',
    templates.thanks,
  ].join('\n');
}

/** Render the message for a payment received from a customer or made to a supplier. */
export function renderPaymentReceipt(facts: PaymentReceiptFacts, locale: Locale): string {
  const templates = setFor(locale);

  return [
    templates.greeting(facts.counterpartyName, facts.businessName),
    '',
    ...templates.paymentReceipt(facts),
    '',
    templates.thanks,
  ].join('\n');
}

/**
 * Render the full account activity for a customer or a supplier.
 *
 * The statement is shared by hand, so it carries every posting of the period
 * rather than a single document.
 */
export function renderAccountStatement(facts: AccountStatementFacts, locale: Locale): string {
  const templates = setFor(locale);

  const lines = [
    templates.greeting(facts.counterpartyName, facts.businessName),
    '',
    ...templates.statementHeading(facts),
    '',
  ];

  if (facts.lines.length === 0) {
    lines.push(locale === 'bn' ? 'এই সময়ে কোনো লেনদেন হয়নি।' : 'No activity in this period.');
  } else {
    for (const line of facts.lines) {
      lines.push(templates.statementLine(line));
    }
  }

  lines.push('', templates.thanks);

  return lines.join('\n');
}
