import { describe, expect, it } from 'vitest';

import { classifyStockStatus, resolveStatusAfterReturn } from '@/lib/finance/rules';

describe('resolveStatusAfterReturn', () => {
  it('marks a fully returned sale as returned (T11)', () => {
    const status = resolveStatusAfterReturn(
      'posted',
      [{ quantity: 4000 }],
      new Map([[0, 4000]]),
    );

    expect(status).toBe('returned');
  });

  it('marks a partially returned sale as partially returned', () => {
    const status = resolveStatusAfterReturn(
      'posted',
      [{ quantity: 4000 }],
      new Map([[0, 1000]]),
    );

    expect(status).toBe('partially_returned');
  });

  it('keeps a fully returned sale returned when only part is returned again', () => {
    const status = resolveStatusAfterReturn(
      'returned',
      [{ quantity: 4000, returnedQuantity: 4000 }],
      new Map([[0, 1000]]),
    );

    expect(status).toBe('returned');
  });

  it('only reaches returned when every line is fully returned', () => {
    const status = resolveStatusAfterReturn(
      'posted',
      [
        { quantity: 4000 },
        { quantity: 2000 },
      ],
      new Map([
        [0, 4000],
        [1, 1000],
      ]),
    );

    expect(status).toBe('partially_returned');
  });

  it('accounts for quantity returned on earlier returns', () => {
    const status = resolveStatusAfterReturn(
      'partially_returned',
      [{ quantity: 4000, returnedQuantity: 2000 }],
      new Map([[0, 2000]]),
    );

    expect(status).toBe('returned');
  });

  it('keeps the current status when nothing was returned', () => {
    const status = resolveStatusAfterReturn('posted', [{ quantity: 4000 }], new Map());

    expect(status).toBe('posted');
  });

  it('does not treat a partially returned line as fully returned', () => {
    const status = resolveStatusAfterReturn(
      'posted',
      [{ quantity: 4000, returnedQuantity: 1000 }],
      new Map([[0, 2999]]),
    );

    expect(status).toBe('partially_returned');
  });
});

describe('classifyStockStatus', () => {
  it('reports out of stock at zero quantity', () => {
    expect(classifyStockStatus(0, 5000)).toBe('out');
  });

  it('reports out of stock for negative quantity', () => {
    expect(classifyStockStatus(-1000, 5000)).toBe('out');
  });

  it('reports low stock at the threshold', () => {
    expect(classifyStockStatus(5000, 5000)).toBe('low');
  });

  it('reports low stock below the threshold', () => {
    expect(classifyStockStatus(2000, 5000)).toBe('low');
  });

  it('reports available above the threshold', () => {
    expect(classifyStockStatus(6000, 5000)).toBe('available');
  });

  it('reports available with a zero threshold and positive stock', () => {
    expect(classifyStockStatus(1000, 0)).toBe('available');
  });
});
