import { describe, expect, it } from 'vitest';

import { allowsFraction, formatQuantity, parseQuantity, parseQuantityAllowZero } from '@/lib/quantity';

describe('parseQuantity', () => {
  it('parses an integer quantity', () => {
    expect(parseQuantity('5')).toBe(5_000);
  });

  it('parses a decimal quantity', () => {
    expect(parseQuantity('2.5')).toBe(2_500);
  });

  it('parses a quantity with three decimals', () => {
    expect(parseQuantity('0.125')).toBe(125);
  });

  it('rejects zero', () => {
    expect(() => parseQuantity('0')).toThrow(/greater than zero/);
  });

  it('rejects a negative quantity', () => {
    expect(() => parseQuantity('-1')).toThrow();
  });

  it('rejects NaN and infinity style input', () => {
    expect(() => parseQuantity('NaN')).toThrow();
    expect(() => parseQuantity('Infinity')).toThrow();
  });

  it('rejects more than three decimal places', () => {
    expect(() => parseQuantity('1.2345')).toThrow(/decimal places/);
  });
});

describe('parseQuantityAllowZero', () => {
  it('accepts zero', () => {
    expect(parseQuantityAllowZero('0')).toBe(0);
    expect(parseQuantityAllowZero('0.00')).toBe(0);
  });

  it('still rejects negatives', () => {
    expect(() => parseQuantityAllowZero('-1')).toThrow();
  });
});

describe('formatQuantity', () => {
  it('formats whole quantities without decimals', () => {
    expect(formatQuantity(5_000)).toBe('5');
  });

  it('formats fractional quantities without trailing zeros', () => {
    expect(formatQuantity(2_500)).toBe('2.5');
    expect(formatQuantity(125)).toBe('0.125');
  });

  it('round-trips a parsed value', () => {
    expect(formatQuantity(parseQuantity('2.5'))).toBe('2.5');
  });
});

describe('allowsFraction', () => {
  it('allows fractions for weight and volume units', () => {
    expect(allowsFraction('kg')).toBe(true);
    expect(allowsFraction('litre')).toBe(true);
  });

  it('does not allow fractions for count units', () => {
    expect(allowsFraction('piece')).toBe(false);
    expect(allowsFraction('box')).toBe(false);
    expect(allowsFraction('dozen')).toBe(false);
  });
});
