import { CURRENCY_SYMBOL } from '@/lib/constants';

/**
 * Display formatters.
 *
 * Money is formatted from integer poisha so no rounding drift reaches the
 * screen. Bangla numerals are used for the Bangla locale, English numerals
 * for English.
 */

export type Locale = 'en' | 'bn';

const LOCALE_TAGS: Record<Locale, string> = {
  en: 'en-BD',
  bn: 'bn-BD',
};

function formatter(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return new Intl.NumberFormat(LOCALE_TAGS[locale], options);
}

/**
 * Format an integer poisha amount as BDT.
 *
 * `showSymbol` adds the ৳ sign. Negative amounts keep the minus sign so the
 * direction is readable without relying on colour.
 */
export function formatMoney(minor: number, locale: Locale = 'en', options: { showSymbol?: boolean } = {}): string {
  const { showSymbol = true } = options;
  const value = minor / 100;

  const formatted = formatter(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

  return showSymbol ? `${CURRENCY_SYMBOL}${formatted}` : formatted;
}

/**
 * Format a money amount without the currency symbol, for table cells where
 * the column heading already names the currency.
 */
export function formatMoneyPlain(minor: number, locale: Locale = 'en'): string {
  return formatter(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/**
 * Format a scaled quantity for display, trimming trailing zeros.
 */
export function formatQuantity(scaled: number, locale: Locale = 'en'): string {
  const value = scaled / 1000;

  return formatter(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(value);
}

/** Backwards-compatible alias for the scaled-quantity formatter. */
export const formatQuantityValue = formatQuantity;

/** Format a plain integer count. */
export function formatCount(value: number, locale: Locale = 'en'): string {
  return formatter(locale, { maximumFractionDigits: 0 }).format(value);
}

/**
 * A signed money value, used where the direction must be explicit.
 */
export function formatSignedMoney(minor: number, locale: Locale = 'en'): string {
  const sign = minor > 0 ? '+' : minor < 0 ? '-' : '';
  return `${sign}${formatMoney(Math.abs(minor), locale)}`;
}
