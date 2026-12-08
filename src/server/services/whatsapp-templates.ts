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

export type WhatsappMessageKind = 'sale_receipt' | 'purchase_receipt' | 'welcome';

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

interface TemplateSet {
  greeting: (name: string, businessName: string) => string;
  saleReceipt: (facts: SaleReceiptFacts) => string[];
  purchaseReceipt: (facts: PurchaseReceiptFacts) => string[];
  welcome: (facts: WelcomeFacts) => string[];
  invoiceLabel: string;
  dateLabel: string;
  totalLabel: string;
  paidLabel: string;
  outstandingLabel: string;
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
  invoiceLabel: 'Invoice',
  dateLabel: 'Date',
  totalLabel: 'Total',
  paidLabel: 'Paid',
  outstandingLabel: 'Outstanding',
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
  invoiceLabel: 'বিল',
  dateLabel: 'তারিখ',
  totalLabel: 'মোট',
  paidLabel: 'পরিশোধ',
  outstandingLabel: 'বাকি',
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
