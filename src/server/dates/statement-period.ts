import 'server-only';

import { BUSINESS_TIMEZONE, type BusinessDate } from '@/lib/dates';
import { formatInTimeZone } from 'date-fns-tz';

/**
 * Default statement period.
 *
 * The default range covers the last 30 days up to the current business date.
 * It is resolved on the server because the current time cannot be read while
 * the client tree is prerendered, so the range is passed down to the view.
 */
export function defaultStatementPeriod(now: Date = new Date()): {
  from: BusinessDate;
  to: BusinessDate;
} {
  const to = formatInTimeZone(now, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
  const from = formatInTimeZone(
    new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    BUSINESS_TIMEZONE,
    'yyyy-MM-dd',
  );

  return { from, to };
}
