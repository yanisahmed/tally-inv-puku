import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/** Business timezone for every merchant in the MVP. */
export const BUSINESS_TIMEZONE = 'Asia/Dhaka';

export type BusinessDate = string; // YYYY-MM-DD

/** Current business date in Asia/Dhaka. */
export function currentBusinessDate(now: Date = new Date()): BusinessDate {
  return formatInTimeZone(now, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
}

/**
 * Convert a business date (YYYY-MM-DD) into the UTC instant that represents
 * the start of that business day in Asia/Dhaka.
 */
export function businessDateToUtcStart(date: BusinessDate): Date {
  return fromZonedTime(`${date}T00:00:00.000`, BUSINESS_TIMEZONE);
}

/** Convert a business date into the UTC instant of the end of that business day. */
export function businessDateToUtcEnd(date: BusinessDate): Date {
  return fromZonedTime(`${date}T23:59:59.999`, BUSINESS_TIMEZONE);
}

/** Half-open UTC range [start, end) covering the given business dates. */
export function businessDateRange(from: BusinessDate, to: BusinessDate): { gte: Date; lt: Date } {
  const start = businessDateToUtcStart(from);
  const end = businessDateToUtcEnd(to);
  // Make the range half-open so adjacent days never double count.
  const exclusiveEnd = new Date(end.getTime() + 1);
  return { gte: start, lt: exclusiveEnd };
}

/** Format a date as a business date string in the merchant timezone. */
export function toBusinessDate(date: Date): BusinessDate {
  return formatInTimeZone(date, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
}

/** Human-readable date in the merchant timezone, e.g. "20 Jan 2025". */
export function formatBusinessDate(date: BusinessDate, locale: 'en' | 'bn' = 'en'): string {
  const utcDate = businessDateToUtcStart(date);
  return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-BD', {
    timeZone: BUSINESS_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(utcDate);
}

/** True when the value matches YYYY-MM-DD and is a real calendar date. */
export function isBusinessDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    return false;
  }

  return parsed.toISOString().slice(0, 10) === value;
}
