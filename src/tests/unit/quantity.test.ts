import { describe, expect, it } from 'vitest';

import {
  allowsFraction,
  combineQuantity,
  formatQuantity,
  parseQuantity,
  parseQuantityAllowZero,
  subdivisionFor,
} from '@/lib/quantity';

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

  it('allows fractions for length units', () => {
    expect(allowsFraction('feet')).toBe(true);
    expect(allowsFraction('inch')).toBe(true);
  });

  it('does not allow fractions for count units', () => {
    expect(allowsFraction('piece')).toBe(false);
    expect(allowsFraction('box')).toBe(false);
    expect(allowsFraction('dozen')).toBe(false);
  });
});

describe('subdivisionFor', () => {
  it('offers gram alongside kilogram', () => {
    expect(subdivisionFor('kg')).toEqual({ unit: 'gram', perPrimary: 1000, decimals: 0 });
  });

  it('offers inch alongside feet', () => {
    expect(subdivisionFor('feet')).toEqual({ unit: 'inch', perPrimary: 12, decimals: 1 });
  });

  it('offers millilitre alongside litre', () => {
    expect(subdivisionFor('litre')).toEqual({ unit: 'millilitre', perPrimary: 1000, decimals: 0 });
  });

  it('offers no smaller unit for a counted unit', () => {
    expect(subdivisionFor('piece')).toBeNull();
    expect(subdivisionFor('box')).toBeNull();
  });
});

describe('combineQuantity', () => {
  it('combines kilograms and grams into one kilogram value', () => {
    expect(combineQuantity('5', '300', subdivisionFor('kg'))).toBe('5.3');
  });

  it('combines feet and inches into one feet value', () => {
    expect(combineQuantity('5', '6', subdivisionFor('feet'))).toBe('5.5');
  });

  it('converts a full inch into a twelfth of a foot', () => {
    expect(combineQuantity('0', '12', subdivisionFor('feet'))).toBe('1');
  });

  it('keeps the primary value when the smaller unit is left blank', () => {
    expect(combineQuantity('5', '', subdivisionFor('kg'))).toBe('5');
  });

  it('keeps the primary value when the smaller unit is zero', () => {
    expect(combineQuantity('5', '0', subdivisionFor('kg'))).toBe('5');
  });

  it('uses the primary value alone when it is filled in', () => {
    expect(combineQuantity('2.5', '', subdivisionFor('kg'))).toBe('2.5');
  });

  it('returns an empty string when nothing is entered', () => {
    expect(combineQuantity('', '', subdivisionFor('kg'))).toBe('');
  });

  it('returns the primary value when the unit has no smaller unit', () => {
    expect(combineQuantity('3', '7', subdivisionFor('piece'))).toBe('3');
  });

  it('rounds to the precision the quantity scale can hold', () => {
    expect(combineQuantity('1', '1', subdivisionFor('feet'))).toBe('1.083');
  });

  it('keeps the primary value when the smaller unit is not a number', () => {
    expect(combineQuantity('5', 'abc', subdivisionFor('kg'))).toBe('5');
  });

  it('combines grams into litres', () => {
    expect(combineQuantity('2', '500', subdivisionFor('litre'))).toBe('2.5');
  });
});
