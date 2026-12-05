/**
 * Product quantity helpers. Quantities are decimals; money is integer minor units.
 * Quantities are carried as strings to avoid binary floating-point drift, and
 * converted to a fixed 3-decimal scaled integer for storage and comparison.
 */

export const QUANTITY_SCALE = 1000;
export const QUANTITY_DECIMALS = 3;

/** Units that allow fractional quantities. */
export const FRACTIONAL_UNITS = ['kg', 'litre', 'gram', 'millilitre'] as const;

export type ProductUnit =
  | 'piece'
  | 'kg'
  | 'litre'
  | 'box'
  | 'bag'
  | 'dozen'
  | 'gram'
  | 'millilitre';

export const PRODUCT_UNITS: ProductUnit[] = [
  'piece',
  'kg',
  'litre',
  'box',
  'bag',
  'dozen',
  'gram',
  'millilitre',
];

/** True when the unit permits a fractional quantity. */
export function allowsFraction(unit: string): boolean {
  return (FRACTIONAL_UNITS as readonly string[]).includes(unit);
}

/**
 * Parse a quantity string into a scaled integer (thousandths).
 * Throws when the value is not a positive decimal.
 */
export function parseQuantity(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input.trim();

  if (raw === '') {
    throw new Error('Quantity is required.');
  }

  if (!/^\d*(\.\d+)?$/.test(raw)) {
    throw new Error('Quantity must be a positive decimal value.');
  }

  const [whole = '0', fraction = ''] = raw.split('.');

  if (fraction.length > QUANTITY_DECIMALS) {
    throw new Error(`Quantity cannot have more than ${QUANTITY_DECIMALS} decimal places.`);
  }

  const padded = fraction.padEnd(QUANTITY_DECIMALS, '0');
  const scaled = Number(whole || '0') * QUANTITY_SCALE + Number(padded || '0');

  if (scaled <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }

  if (!Number.isSafeInteger(scaled)) {
    throw new Error('Quantity is out of range.');
  }

  return scaled;
}

/** Parse a quantity allowing zero, used for thresholds and opening balances. */
export function parseQuantityAllowZero(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input.trim();

  if (raw === '' || raw === '0' || raw === '0.0' || raw === '0.00' || raw === '0.000') {
    return 0;
  }

  return parseQuantity(raw);
}

/** Convert a scaled integer quantity back to a decimal string. */
export function formatQuantity(scaled: number): string {
  const sign = scaled < 0 ? '-' : '';
  const absolute = Math.abs(scaled);
  const whole = Math.floor(absolute / QUANTITY_SCALE);
  const fraction = absolute % QUANTITY_SCALE;

  if (fraction === 0) {
    return `${sign}${whole}`;
  }

  return `${sign}${whole}.${String(fraction).padStart(QUANTITY_DECIMALS, '0').replace(/0+$/, '')}`;
}

/** Add two scaled quantities. */
export function addQuantity(left: number, right: number): number {
  return left + right;
}

/** Subtract two scaled quantities. */
export function subtractQuantity(left: number, right: number): number {
  return left - right;
}
