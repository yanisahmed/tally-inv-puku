import { describe, expect, it } from 'vitest';

import {
  calculateGrossProfit,
  calculateSaleTotals,
  splitSalePayment,
  splitPurchasePayment,
} from '@/lib/finance/transactions';

describe('calculateSaleTotals', () => {
  it('totals a single line (T01)', () => {
    const totals = calculateSaleTotals([{ quantity: 2, unitPriceMinor: 95_000, discountMinor: 0 }]);

    expect(totals.subtotalMinor).toBe(190_000);
    expect(totals.discountMinor).toBe(0);
    expect(totals.totalMinor).toBe(190_000);
  });

  it('applies a line discount (T23)', () => {
    const totals = calculateSaleTotals([{ quantity: 2, unitPriceMinor: 100_000, discountMinor: 30_000 }]);

    expect(totals.subtotalMinor).toBe(200_000);
    expect(totals.discountMinor).toBe(30_000);
    expect(totals.totalMinor).toBe(170_000);
  });

  it('totals multiple lines', () => {
    const totals = calculateSaleTotals([
      { quantity: 2, unitPriceMinor: 95_000, discountMinor: 0 },
      { quantity: 1, unitPriceMinor: 50_000, discountMinor: 5_000 },
    ]);

    expect(totals.subtotalMinor).toBe(240_000);
    expect(totals.discountMinor).toBe(5_000);
    expect(totals.totalMinor).toBe(235_000);
  });

  it('handles a fractional quantity without float drift', () => {
    const totals = calculateSaleTotals([{ quantity: '1.5', unitPriceMinor: 80_000, discountMinor: 0 }]);

    expect(totals.subtotalMinor).toBe(120_000);
  });

  it('rejects a discount larger than the line', () => {
    expect(() =>
      calculateSaleTotals([{ quantity: 1, unitPriceMinor: 1_000, discountMinor: 2_000 }]),
    ).toThrow(/cannot exceed the line total/);
  });

  it('rejects a negative discount', () => {
    expect(() =>
      calculateSaleTotals([{ quantity: 1, unitPriceMinor: 1_000, discountMinor: -1 }]),
    ).toThrow(/cannot be negative/);
  });
});

describe('splitSalePayment', () => {
  it('splits a fully cash sale (T01)', () => {
    expect(splitSalePayment(190_000, 190_000)).toEqual({ paidMinor: 190_000, receivableMinor: 0 });
  });

  it('splits a fully credit sale (T02)', () => {
    expect(splitSalePayment(140_000, 0)).toEqual({ paidMinor: 0, receivableMinor: 140_000 });
  });

  it('splits a partial sale (T03)', () => {
    expect(splitSalePayment(180_000, 80_000)).toEqual({ paidMinor: 80_000, receivableMinor: 100_000 });
  });

  it('rejects collecting more than the sale total', () => {
    expect(() => splitSalePayment(190_000, 190_001)).toThrow(/cannot exceed the sale total/);
  });

  it('rejects a negative collected amount', () => {
    expect(() => splitSalePayment(190_000, -1)).toThrow(/cannot be negative/);
  });
});

describe('splitPurchasePayment', () => {
  it('splits a credit purchase (T06)', () => {
    expect(splitPurchasePayment(500_000, 0)).toEqual({ paidMinor: 0, receivableMinor: 500_000 });
  });

  it('splits a partial purchase (T19)', () => {
    expect(splitPurchasePayment(200_000, 120_000)).toEqual({ paidMinor: 120_000, receivableMinor: 80_000 });
  });

  it('rejects paying more than the purchase total', () => {
    expect(() => splitPurchasePayment(200_000, 200_001)).toThrow(/cannot exceed the purchase total/);
  });
});

describe('calculateGrossProfit', () => {
  it('computes net sales, gross profit and operating profit (T19, T22)', () => {
    // Gross sales 3300, no returns, COGS 1500, expenses 300.
    const result = calculateGrossProfit({
      grossSalesMinor: 330_000,
      salesReturnsMinor: 0,
      cogsMinor: 150_000,
      operatingExpensesMinor: 30_000,
    });

    expect(result.netSalesMinor).toBe(330_000);
    expect(result.grossProfitMinor).toBe(180_000);
    expect(result.operatingProfitMinor).toBe(150_000);
  });

  it('subtracts sales returns from gross sales (T11)', () => {
    const result = calculateGrossProfit({
      grossSalesMinor: 280_000,
      salesReturnsMinor: 70_000,
      cogsMinor: 100_000,
      operatingExpensesMinor: 0,
    });

    expect(result.netSalesMinor).toBe(210_000);
    expect(result.grossProfitMinor).toBe(110_000);
  });

  it('reports a loss when expenses exceed gross profit', () => {
    const result = calculateGrossProfit({
      grossSalesMinor: 100_000,
      salesReturnsMinor: 0,
      cogsMinor: 90_000,
      operatingExpensesMinor: 25_000,
    });

    expect(result.grossProfitMinor).toBe(10_000);
    expect(result.operatingProfitMinor).toBe(-15_000);
  });
});
