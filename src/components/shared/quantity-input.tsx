'use client';

import { Input } from '@/components/ui';
import { combineQuantity, subdivisionFor, type UnitSubdivision } from '@/lib/quantity';

/**
 * Compound quantity entry.
 *
 * Some units are entered in two parts: a merchant who picks "Kilogram" also
 * gets a "Gram" box so they can write "5 kg 300 g", and "Feet" comes with an
 * "Inch" box for "5 ft 6 in". The smaller box starts at 0 and the two parts
 * are combined into a single quantity in the larger unit before the value is
 * stored, because a product holds one quantity and one unit.
 */

export interface QuantityInputProps {
  /** The unit the quantity is measured in. */
  unit: string;
  /** Label of the larger unit, e.g. "Kilogram". */
  unitLabel: string;
  /** Label of the smaller unit, e.g. "Gram". */
  subUnitLabel?: string;
  /** Value of the larger unit box. */
  value: string;
  /** Value of the smaller unit box. */
  subValue?: string;
  /** Called with the larger unit box value. */
  onValueChange: (value: string) => void;
  /** Called with the smaller unit box value. */
  onSubValueChange?: (value: string) => void;
  /** Identifier used for the larger unit box. */
  id: string;
  /** Identifier used for the smaller unit box. */
  subId?: string;
  /** Accessible label for the larger unit box. */
  label: string;
  /** Validation message shown under the control. */
  error?: string;
  /** Hint shown under the control. */
  hint?: string;
  /** Whether the field is required. */
  required?: boolean;
  /** Decimal places accepted by the larger unit box. */
  decimals?: number;
}

export function QuantityInput({
  unit,
  unitLabel,
  subUnitLabel,
  value,
  subValue,
  onValueChange,
  onSubValueChange,
  id,
  subId,
  label,
  error,
  hint,
  required,
  decimals = 3,
}: QuantityInputProps) {
  const subdivision: UnitSubdivision | null = subdivisionFor(unit);

  if (!subdivision || !onSubValueChange) {
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
          {required ? <span className="ml-0.5 text-destructive">*</span> : null}
        </label>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            inputMode="decimal"
            min="0"
            step={decimals === 0 ? '1' : 'any'}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            required={required}
          />
          <span className="shrink-0 text-sm text-muted-foreground">{unitLabel}</span>
        </div>
        {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        {error ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const subIdForInput = subId ?? `${id}-${subdivision.unit}`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required ? <span className="ml-0.5 text-destructive">*</span> : null}
      </label>

      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step={decimals === 0 ? '1' : 'any'}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          required={required}
        />
        <span className="shrink-0 text-sm text-muted-foreground">{unitLabel}</span>

        <span aria-hidden="true" className="text-sm text-muted-foreground">
          +
        </span>

        <Input
          id={subIdForInput}
          type="number"
          inputMode="decimal"
          min="0"
          step={subdivision.decimals === 0 ? '1' : 'any'}
          value={subValue ?? ''}
          placeholder="0"
          onChange={(event) => onSubValueChange(event.target.value)}
        />
        <span className="shrink-0 text-sm text-muted-foreground">
          {subUnitLabel ?? subdivision.unit}
        </span>
      </div>

      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p className="text-xs font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Combine the two boxes of a compound quantity into one decimal string.
 *
 * Exported so the forms can build the value they send to the API without
 * repeating the conversion.
 */
export function quantityValue(
  primary: string,
  sub: string | undefined,
  unit: string,
): string {
  return combineQuantity(primary, sub, subdivisionFor(unit));
}
