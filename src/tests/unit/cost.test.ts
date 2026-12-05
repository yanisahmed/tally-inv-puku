import { describe, expect, it } from 'vitest';

import {
  applyPurchase,
  applyPurchaseReturn,
  applyQuantityAdjustment,
  applySale,
  applySalesReturn,
  estimateStockValue,
  reversePurchase,
  reverseSale,
  type InventoryState,
} from '@/lib/finance/cost';

/** Quantity helper: 10 units scaled by 1000. */
const qty = (units: number): number => Math.round(units * 1000);

describe('applyPurchase', () => {
  it('sets the average cost when the stock was empty (T06)', () => {
    const result = applyPurchase({ quantity: 0, valueMinor: 0 }, qty(10), 500_000);

    expect(result.quantity).toBe(qty(10));
    expect(result.valueMinor).toBe(500_000);
    expect(result.averageCostMinor).toBe(50_000);
  });

  it('recalculates the moving average cost (T09)', () => {
    // 10 units at 800 -> value 8000, then 10 units at 900 -> value 9000.
    const start: InventoryState = { quantity: qty(10), valueMinor: 800_000 };
    const result = applyPurchase(start, qty(10), 900_000);

    expect(result.quantity).toBe(qty(20));
    expect(result.valueMinor).toBe(1_700_000);
    // (8000 + 9000) / 20 = 850
    expect(result.averageCostMinor).toBe(85_000);
  });
});

describe('applySale', () => {
  it('deducts stock at the current average cost (T01)', () => {
    // 20 units at 800, sell 2.
    const state: InventoryState = { quantity: qty(20), valueMinor: 1_600_000 };
    const result = applySale(state, qty(2));

    expect(result.quantity).toBe(qty(18));
    expect(result.cogsMinor).toBe(160_000);
    expect(result.valueMinor).toBe(1_440_000);
    expect(result.unitCostMinor).toBe(80_000);
  });

  it('computes COGS for a partial unit (T03)', () => {
    // 5 units at 400, sell 3.
    const state: InventoryState = { quantity: qty(5), valueMinor: 200_000 };
    const result = applySale(state, qty(3));

    expect(result.quantity).toBe(qty(2));
    expect(result.cogsMinor).toBe(120_000);
  });

  it('rejects a sale larger than the available stock (T17)', () => {
    const state: InventoryState = { quantity: qty(3), valueMinor: 240_000 };
    expect(() => applySale(state, qty(5))).toThrow(/exceeds the available stock/);
  });

  it('rejects a non-positive quantity (T16)', () => {
    const state: InventoryState = { quantity: qty(3), valueMinor: 240_000 };
    expect(() => applySale(state, 0)).toThrow(/greater than zero/);
  });
});

describe('applySalesReturn', () => {
  it('restores stock and value at the original sold cost (T11)', () => {
    // Original sale: 4 units, unit cost 500, one unit returned.
    const state: InventoryState = { quantity: qty(0), valueMinor: 0 };
    const result = applySalesReturn(state, qty(1), 50_000);

    expect(result.quantity).toBe(qty(1));
    expect(result.valueMinor).toBe(50_000);
    expect(result.averageCostMinor).toBe(50_000);
  });

  it('uses the stored line cost rather than the current average', () => {
    // Current stock is valued at 600, but the return restores the original 500.
    const state: InventoryState = { quantity: qty(10), valueMinor: 600_000 };
    const result = applySalesReturn(state, qty(2), 50_000);

    expect(result.quantity).toBe(qty(12));
    expect(result.valueMinor).toBe(700_000);
  });
});

describe('applyPurchaseReturn', () => {
  it('removes stock and value at the original purchase cost (T10)', () => {
    // Original purchase 10 units at 500; current average is 600.
    const state: InventoryState = { quantity: qty(20), valueMinor: 1_200_000 };
    const result = applyPurchaseReturn(state, qty(2), 50_000);

    expect(result.quantity).toBe(qty(18));
    // Value falls by the original purchase cost of 1000, not by 2 x 600.
    expect(result.valueMinor).toBe(1_100_000);
  });

  it('rejects a return larger than the available stock', () => {
    const state: InventoryState = { quantity: qty(1), valueMinor: 50_000 };
    expect(() => applyPurchaseReturn(state, qty(5), 50_000)).toThrow(/exceeds the available stock/);
  });
});

describe('applyQuantityAdjustment', () => {
  it('keeps the average cost unchanged for an increase', () => {
    const state: InventoryState = { quantity: qty(10), valueMinor: 800_000 };
    const result = applyQuantityAdjustment(state, qty(5));

    expect(result.quantity).toBe(qty(15));
    expect(result.valueMinor).toBe(1_200_000);
    expect(result.averageCostMinor).toBe(80_000);
  });

  it('keeps the average cost unchanged for a decrease', () => {
    const state: InventoryState = { quantity: qty(10), valueMinor: 800_000 };
    const result = applyQuantityAdjustment(state, -qty(5));

    expect(result.quantity).toBe(qty(5));
    expect(result.valueMinor).toBe(400_000);
    expect(result.averageCostMinor).toBe(80_000);
  });

  it('rejects an adjustment that would make the stock negative', () => {
    const state: InventoryState = { quantity: qty(3), valueMinor: 240_000 };
    expect(() => applyQuantityAdjustment(state, -qty(5))).toThrow(/negative/);
  });

  it('rejects a zero adjustment', () => {
    const state: InventoryState = { quantity: qty(3), valueMinor: 240_000 };
    expect(() => applyQuantityAdjustment(state, 0)).toThrow(/cannot be zero/);
  });
});

describe('reverseSale', () => {
  it('restores the stock and the original cost into inventory (T12)', () => {
    // 2 units were sold at cost 500 from a stock of 8 units at 500.
    const state: InventoryState = { quantity: qty(8), valueMinor: 400_000 };
    const result = reverseSale(state, qty(2), 50_000);

    expect(result.quantity).toBe(qty(10));
    expect(result.valueMinor).toBe(500_000);
    expect(result.averageCostMinor).toBe(50_000);
  });
});

describe('reversePurchase', () => {
  it('removes the stock and value added by the purchase (T13)', () => {
    // A credit purchase of 10 units at 500 was added on top of 5 units at 500.
    const state: InventoryState = { quantity: qty(15), valueMinor: 750_000 };
    const result = reversePurchase(state, qty(10), 50_000);

    expect(result.quantity).toBe(qty(5));
    expect(result.valueMinor).toBe(250_000);
    expect(result.averageCostMinor).toBe(50_000);
  });

  it('refuses to reverse more than the current stock', () => {
    const state: InventoryState = { quantity: qty(5), valueMinor: 250_000 };
    expect(() => reversePurchase(state, qty(10), 50_000)).toThrow(/larger than the current stock/);
  });
});

describe('estimateStockValue', () => {
  it('values a fractional quantity', () => {
    // 2.5 units at 800 = 2000
    expect(estimateStockValue(qty(2.5), 80_000)).toBe(200_000);
  });
});

describe('inventory reconciliation invariant', () => {
  it('keeps stock quantity and value consistent across a full cycle', () => {
    // Open 20 units at 800.
    const opened = applyPurchase({ quantity: 0, valueMinor: 0 }, qty(20), 1_600_000);

    // Sell 3 units.
    const afterSale = applySale(opened, qty(3));

    // Buy 10 units at 900.
    const afterPurchase = applyPurchase(afterSale, qty(10), 900_000);

    // Movement totals must equal the projection.
    const movementQuantity = qty(20) - qty(3) + qty(10);
    expect(afterPurchase.quantity).toBe(movementQuantity);

    // Value: opening + purchase - COGS
    const movementValue = 1_600_000 + 900_000 - afterSale.cogsMinor;
    expect(afterPurchase.valueMinor).toBe(movementValue);
  });
});
