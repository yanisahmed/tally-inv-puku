import { describe, expect, it } from 'vitest';

import {
  businessDateRange,
  businessDateToUtcStart,
  currentBusinessDate,
  isBusinessDateString,
  toBusinessDate,
} from '@/lib/dates';

describe('isBusinessDateString', () => {
  it('accepts a valid date', () => {
    expect(isBusinessDateString('2025-01-20')).toBe(true);
  });

  it('rejects a malformed date', () => {
    expect(isBusinessDateString('2025-1-20')).toBe(false);
    expect(isBusinessDateString('20-01-2025')).toBe(false);
  });

  it('rejects an impossible calendar date', () => {
    expect(isBusinessDateString('2025-02-30')).toBe(false);
    expect(isBusinessDateString('2025-13-01')).toBe(false);
  });
});

describe('businessDateToUtcStart', () => {
  it('maps the Dhaka business day to the correct UTC instant', () => {
    // Asia/Dhaka is UTC+6 with no daylight saving, so midnight is 18:00 UTC the day before.
    expect(businessDateToUtcStart('2025-01-20').toISOString()).toBe('2025-01-19T18:00:00.000Z');
  });
});

describe('businessDateRange', () => {
  it('covers the whole business day and is half-open', () => {
    const range = businessDateRange('2025-01-20', '2025-01-20');
    expect(range.gte.toISOString()).toBe('2025-01-19T18:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2025-01-20T18:00:00.000Z');
  });

  it('spans multiple days', () => {
    const range = businessDateRange('2025-01-20', '2025-01-22');
    expect(range.gte.toISOString()).toBe('2025-01-19T18:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2025-01-22T18:00:00.000Z');
  });
});

describe('toBusinessDate', () => {
  it('maps a UTC instant that is already the next Dhaka day correctly', () => {
    // 2025-01-19T18:30:00Z is 2025-01-20 00:30 in Dhaka.
    expect(toBusinessDate(new Date('2025-01-19T18:30:00.000Z'))).toBe('2025-01-20');
  });

  it('keeps a daytime instant on the same Dhaka day', () => {
    expect(toBusinessDate(new Date('2025-01-20T06:00:00.000Z'))).toBe('2025-01-20');
  });
});

describe('currentBusinessDate', () => {
  it('returns a YYYY-MM-DD string', () => {
    expect(currentBusinessDate(new Date('2025-06-15T10:00:00.000Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
