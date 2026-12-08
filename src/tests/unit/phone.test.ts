import { describe, expect, it } from 'vitest';

import { isDeliverablePhone, normalizePhone } from '@/lib/phone';

describe('normalizePhone', () => {
  it('turns a local Bangladeshi number into international form', () => {
    expect(normalizePhone('01712345678')).toBe('+8801712345678');
    expect(normalizePhone('01812345678')).toBe('+8801812345678');
    expect(normalizePhone('01912345678')).toBe('+8801912345678');
  });

  it('keeps a number that is already in international form', () => {
    expect(normalizePhone('+8801712345678')).toBe('+8801712345678');
  });

  it('strips spaces, dashes and brackets', () => {
    expect(normalizePhone('017-1234-5678')).toBe('+8801712345678');
    expect(normalizePhone('017 1234 5678')).toBe('+8801712345678');
    expect(normalizePhone('(017) 1234 5678')).toBe('+8801712345678');
  });

  it('handles a number without a leading zero', () => {
    expect(normalizePhone('1712345678')).toBe('+8801712345678');
  });

  it('returns null for a number that cannot be used', () => {
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('   ')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
  });

  it('reports whether a number can be delivered', () => {
    expect(isDeliverablePhone('01712345678')).toBe(true);
    expect(isDeliverablePhone('123')).toBe(false);
  });
});
