export const CURRENCY = 'BDT';
export const CURRENCY_SYMBOL = '৳';

export const SESSION_COOKIE_DEFAULT_NAME = 'app_session';
export const SESSION_TTL_DAYS_DEFAULT = 14;

export const IDEMPOTENCY_TTL_HOURS = 24;

export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export const PAYMENT_METHOD_CODES = ['cash', 'bank', 'mfs'] as const;
export type PaymentMethodCode = (typeof PAYMENT_METHOD_CODES)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, { en: string; bn: string }> = {
  cash: { en: 'Cash', bn: 'নগদ' },
  bank: { en: 'Bank', bn: 'ব্যাংক' },
  mfs: { en: 'Mobile Financial Service', bn: 'মোবাইল ব্যাংকিং' },
};

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

/** Fields that must never be writable through a generic update payload. */
export const PROTECTED_FIELDS = [
  '_id',
  'businessId',
  'version',
  'stockQuantity',
  'inventoryValueMinor',
  'averageCostMinor',
  'createdAt',
  'updatedAt',
] as const;

export const REQUEST_ID_HEADER = 'x-request-id';
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
