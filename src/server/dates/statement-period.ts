import 'server-only';

import { BUSINESS_TIMEZONE, type BusinessDate } from '@/lib/dates';
import { formatInTimeZone } from 'date-fns-tz';
import { connection } from 'next/server';

/**
 * Default statement period.
 *
 * The default range covers the last 30 days up to the current business date.
 * The current time cannot be read while a route is prerendered, so the caller
 * must already be rendering at request time.
 */
export async function defaultStatementPeriod(): Promise<{
  from: BusinessDate;
  to: BusinessDate;
}> {
  // Marks the route as request-time before the clock is read below.
  await connection();

  const now = new Date();
  const to = formatInTimeZone(now, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
  const from = formatInTimeZone(
    new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    BUSINESS_TIMEZONE,
    'yyyy-MM-dd',
  );

  return { from, to };
}
