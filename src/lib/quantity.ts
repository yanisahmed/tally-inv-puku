/**
 * Product quantity helpers. Quantities are decimals; money is integer minor units.
 * Quantities are carried as strings to avoid binary floating-point drift, and
 * converted to a fixed 3-decimal scaled integer for storage and comparison.
 */

export const QUANTITY_SCALE = 1000;
export const QUANTITY_DECIMALS = 3;

/** Units that allow fractional quantities. */
export const FRACTIONAL_UNITS = ['kg', 'litre', 'gram', 'millilitre', 'feet', 'inch'] as const;

export type ProductUnit =
  | 'piece'
  | 'kg'
  | 'litre'
  | 'box'
  | 'bag'
  | 'dozen'
  | 'gram'
  | 'millilitre'
  | 'feet'
  | 'inch';

export const PRODUCT_UNITS: ProductUnit[] = [
  'piece',
  'kg',
  'litre',
  'box',
  'bag',
  'dozen',
  'gram',
  'millilitre',
  'feet',
  'inch',
];

/**
 * A unit that a larger unit can be broken into.
 *
 * A merchant may enter stock as "5 kg 300 g", so the smaller unit is offered
 * alongside the larger one and the two are combined into a single quantity in
 * the larger unit before it is stored.
 */
export interface UnitSubdivision {
  /** The smaller unit. */
  unit: ProductUnit;
  /** How many of the smaller unit make one of the larger unit. */
  perPrimary: number;
  /** How many decimal places the smaller unit is entered in. */
  decimals: number;
}

/**
 * The units that have a smaller unit, keyed by the larger unit.
 *
 * `feet` is offered with `inch` the same way `kg` is offered with `gram`.
 */
export const UNIT_SUBDIVISIONS: Partial<Record<ProductUnit, UnitSubdivision>> = {
  kg: { unit: 'gram', perPrimary: 1000, decimals: 0 },
  litre: { unit: 'millilitre', perPrimary: 1000, decimals: 0 },
  feet: { unit: 'inch', perPrimary: 12, decimals: 1 },
};

/** The smaller unit offered with the given unit, if any. */
export function subdivisionFor(unit: string): UnitSubdivision | null {
  return UNIT_SUBDIVISIONS[unit as ProductUnit] ?? null;
}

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

/**
 * Combine a primary quantity with its smaller unit into one decimal string in
 * the primary unit.
 *
 * "5 kg 300 g" becomes "5.3" and "5 feet 6 inch" becomes "5.5". The result is
 * a plain decimal string so it can be sent to the API unchanged.
 *
 * Returns an empty string when neither part is filled in, so the caller can
 * treat it as "not entered".
 */
export function combineQuantity(primary: string, sub?: string, subdivision?: UnitSubdivision | null): string {
  const primaryRaw = primary.trim();
  const subRaw = (sub ?? '').trim();

  if (primaryRaw === '' && subRaw === '') {
    return '';
  }

  const primaryValue = primaryRaw === '' ? 0 : Number.parseFloat(primaryRaw);
  const subValue = subRaw === '' ? 0 : Number.parseFloat(subRaw);

  if (!Number.isFinite(primaryValue) || !Number.isFinite(subValue)) {
    return primaryRaw;
  }

  if (!subdivision) {
    return primaryRaw;
  }

  // The smaller unit is converted into the primary unit and rounded to the
  // precision the quantity scale can hold.
  const combined = primaryValue + subValue / subdivision.perPrimary;

  return String(Number(combined.toFixed(QUANTITY_DECIMALS)));
}
