/**
 * Money helpers. All amounts are integer BDT poisha (1 BDT = 100 poisha).
 * No floating-point arithmetic is used anywhere in the money path.
 */

export const MINOR_PER_MAJOR = 100;

/** Parse a user-entered decimal string ("1250.50") into integer poisha. */
export function parseAmountToMinor(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input.trim();

  if (raw === '') {
    throw new Error('Amount is required.');
  }

  if (!/^-?\d*(\.\d*)?$/.test(raw)) {
    throw new Error('Amount must be a valid number.');
  }

  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;

  const [whole = '0', fraction = ''] = unsigned.split('.');

  if (fraction.length > 2) {
    throw new Error('Amount cannot have more than two decimal places.');
  }

  const paddedFraction = fraction.padEnd(2, '0');
  const minor = Number(whole || '0') * MINOR_PER_MAJOR + Number(paddedFraction || '0');

  if (!Number.isSafeInteger(minor)) {
    throw new Error('Amount is out of range.');
  }

  return negative ? -minor : minor;
}

/** Convert integer poisha back to a decimal number for display purposes only. */
export function minorToAmount(minor: number): number {
  return minor / MINOR_PER_MAJOR;
}

/** Format integer poisha as a plain decimal string ("1250.50"). */
export function formatMinorAsDecimal(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const absolute = Math.abs(minor);
  const whole = Math.floor(absolute / MINOR_PER_MAJOR);
  const fraction = absolute % MINOR_PER_MAJOR;
  return `${sign}${whole}.${String(fraction).padStart(2, '0')}`;
}

/**
 * Multiply a unit price by a quantity and round half-up to integer poisha.
 * Quantity is a decimal string to avoid binary float drift.
 */
export function multiplyPriceByQuantity(unitPriceMinor: number, quantity: string | number): number {
  const quantityValue = typeof quantity === 'number' ? String(quantity) : quantity.trim();

  if (!/^\d*(\.\d+)?$/.test(quantityValue)) {
    throw new Error('Quantity must be a positive decimal value.');
  }

  const [whole = '0', fraction = ''] = quantityValue.split('.');
  const scale = 10 ** fraction.length;
  const scaledQuantity = Number(whole || '0') * scale + Number(fraction || '0');

  const numerator = unitPriceMinor * scaledQuantity;
  const rounded = Math.round(numerator / scale);

  if (!Number.isSafeInteger(rounded)) {
    throw new Error('Computed line total is out of range.');
  }

  return rounded;
}

/** Round a ratio to the nearest integer, half away from zero. */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error('Cannot round a non-finite value.');
  }

  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Allocate a total discount across weighted amounts so the allocations sum
 * exactly to the discount. The largest amount absorbs the rounding remainder.
 */
export function allocateDiscount(totalDiscount: number, amounts: number[]): number[] {
  if (totalDiscount === 0) {
    return amounts.map(() => 0);
  }

  const total = amounts.reduce((sum, amount) => sum + amount, 0);

  if (total <= 0) {
    throw new Error('Cannot allocate a discount across a zero-value total.');
  }

  const rawAllocations = amounts.map((amount) => (amount / total) * totalDiscount);
  const floored = rawAllocations.map((value) => Math.floor(value));

  let remainder = totalDiscount - floored.reduce((sum, value) => sum + value, 0);

  // Distribute the remainder to the largest lines first so the result is deterministic.
  const order = amounts
    .map((amount, index) => ({ amount, index }))
    .sort((left, right) => right.amount - left.amount || left.index - right.index);

  for (const entry of order) {
    if (remainder === 0) break;
    floored[entry.index] += 1;
    remainder -= 1;
  }

  return floored;
}

/** Sum of integer amounts. */
export function sumMinor(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
