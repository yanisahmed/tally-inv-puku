import { describe, expect, it } from 'vitest';

import {
  allocateDiscount,
  formatMinorAsDecimal,
  multiplyPriceByQuantity,
  parseAmountToMinor,
  roundHalfAwayFromZero,
  sumMinor,
} from '@/lib/money';

describe('parseAmountToMinor', () => {
  it('converts whole taka to poisha', () => {
    expect(parseAmountToMinor('1250')).toBe(125_000);
  });

  it('converts taka and poisha', () => {
    expect(parseAmountToMinor('1250.50')).toBe(125_050);
  });

  it('treats a single decimal place as tens of poisha', () => {
    expect(parseAmountToMinor('12.5')).toBe(1_250);
  });

  it('parses negative amounts', () => {
    expect(parseAmountToMinor('-300.25')).toBe(-30_025);
  });

  it('rejects values with more than two decimal places', () => {
    expect(() => parseAmountToMinor('10.005')).toThrow(/two decimal places/);
  });

  it('rejects non-numeric input', () => {
    expect(() => parseAmountToMinor('12abc')).toThrow();
    expect(() => parseAmountToMinor('')).toThrow(/required/);
  });

  it('rejects a currency symbol', () => {
    expect(() => parseAmountToMinor('৳100')).toThrow();
  });
});

describe('formatMinorAsDecimal', () => {
  it('always renders two decimal places', () => {
    expect(formatMinorAsDecimal(125_000)).toBe('1250.00');
    expect(formatMinorAsDecimal(125_050)).toBe('1250.50');
  });

  it('round-trips through parseAmountToMinor', () => {
    expect(parseAmountToMinor(formatMinorAsDecimal(999_999))).toBe(999_999);
  });
});

describe('multiplyPriceByQuantity', () => {
  it('multiplies an integer quantity exactly', () => {
    expect(multiplyPriceByQuantity(95_000, 2)).toBe(190_000);
  });

  it('multiplies a decimal quantity without float drift', () => {
    // 800 poisha x 1.5 = 1200 poisha exactly.
    expect(multiplyPriceByQuantity(800, '1.5')).toBe(1_200);
  });

  it('rounds a repeating decimal to the nearest poisha', () => {
    // 100 poisha x 0.333 = 33.3 -> 33
    expect(multiplyPriceByQuantity(100, '0.333')).toBe(33);
    // 100 poisha x 0.335 = 33.5 -> 34
    expect(multiplyPriceByQuantity(100, '0.335')).toBe(34);
  });

  it('handles a large quantity safely', () => {
    expect(multiplyPriceByQuantity(100, '100000')).toBe(10_000_000);
  });

  it('rejects a negative quantity', () => {
    expect(() => multiplyPriceByQuantity(100, '-1')).toThrow();
  });
});

describe('allocateDiscount', () => {
  it('allocates exactly the discount total', () => {
    const allocations = allocateDiscount(300, [1_000, 1_000]);
    expect(sumMinor(allocations)).toBe(300);
  });

  it('is deterministic when several lines are equal', () => {
    const allocations = allocateDiscount(300, [1_000, 1_000, 1_000]);
    expect(sumMinor(allocations)).toBe(300);
    expect(allocations).toEqual([100, 100, 100]);
  });

  it('gives the rounding remainder to the largest line', () => {
    const allocations = allocateDiscount(100, [1_001, 1_000]);
    expect(sumMinor(allocations)).toBe(100);
    expect(allocations[0]).toBe(51);
  });

  it('returns zeros for a zero discount', () => {
    expect(allocateDiscount(0, [100, 200])).toEqual([0, 0]);
  });
});

describe('roundHalfAwayFromZero', () => {
  it('rounds halves away from zero', () => {
    expect(roundHalfAwayFromZero(0.5)).toBe(1);
    expect(roundHalfAwayFromZero(-0.5)).toBe(-1);
    expect(roundHalfAwayFromZero(1.4)).toBe(1);
  });
});
