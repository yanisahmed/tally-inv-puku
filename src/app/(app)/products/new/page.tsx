'use client';

import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

const PRODUCT_UNITS = [
  { code: 'piece', label: 'Piece' },
  { code: 'kg', label: 'Kilogram' },
  { code: 'litre', label: 'Litre' },
  { code: 'box', label: 'Box' },
  { code: 'bag', label: 'Bag' },
  { code: 'dozen', label: 'Dozen' },
  { code: 'gram', label: 'Gram' },
  { code: 'millilitre', label: 'Millilitre' },
];

/** Product creation form. */
export default function NewProductPage() {
  const dictionary = useDictionary();

  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    unit: 'piece',
    purchaseCost: '',
    sellingPrice: '',
    openingStock: '',
    lowStockThreshold: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post(
        '/api/products',
        {
          name: form.name,
          sku: form.sku,
          barcode: form.barcode || null,
          unit: form.unit,
          // The client parses the decimal amount into integer poisha.
          purchaseCostMinor: Math.round(Number.parseFloat(form.purchaseCost || '0') * 100),
          sellingPriceMinor: Math.round(Number.parseFloat(form.sellingPrice || '0') * 100),
          openingStock: form.openingStock || null,
          lowStockThreshold: form.lowStockThreshold
            ? Number.parseFloat(form.lowStockThreshold)
            : undefined,
        },
        { idempotencyKey: newIdempotencyKey() },
      );

      setIsSaved(true);
    } catch (caught: unknown) {
      if (caught instanceof ApiRequestError) {
        setFieldErrors(caught.fields);
        setFormError(caught.message);
      } else {
        setFormError(dictionary.common.saveFailed);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSaved) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <span aria-hidden="true" className="text-4xl text-success">
          ✓
        </span>
        <p className="text-sm font-medium">{dictionary.actions.addProduct}</p>
        <Button onClick={() => setIsSaved(false)}>{dictionary.actions.addProduct}</Button>
      </Card>
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.actions.addProduct}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-4">
        <Field label={dictionary.product.name} htmlFor="name" error={fieldErrors.name?.[0]} required>
          <Input
            id="name"
            value={form.name}
            onChange={(event) => update('name', event.target.value)}
            required
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={dictionary.product.sku} htmlFor="sku" error={fieldErrors.sku?.[0]} required>
            <Input
              id="sku"
              value={form.sku}
              onChange={(event) => update('sku', event.target.value)}
              required
            />
          </Field>

          <Field
            label={dictionary.product.barcode}
            htmlFor="barcode"
            error={fieldErrors.barcode?.[0]}
            hint={dictionary.common.optional}
          >
            <Input
              id="barcode"
              inputMode="numeric"
              value={form.barcode}
              onChange={(event) => update('barcode', event.target.value)}
            />
          </Field>
        </div>

        <Field label={dictionary.product.unit} htmlFor="unit" required>
          <select
            id="unit"
            value={form.unit}
            onChange={(event) => update('unit', event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            {PRODUCT_UNITS.map((unit) => (
              <option key={unit.code} value={unit.code}>
                {unit.label}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label={dictionary.product.purchaseCost}
            htmlFor="purchaseCost"
            error={fieldErrors.purchaseCostMinor?.[0]}
            required
          >
            <Input
              id="purchaseCost"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.purchaseCost}
              onChange={(event) => update('purchaseCost', event.target.value)}
              required
            />
          </Field>

          <Field
            label={dictionary.product.sellingPrice}
            htmlFor="sellingPrice"
            error={fieldErrors.sellingPriceMinor?.[0]}
            required
          >
            <Input
              id="sellingPrice"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.sellingPrice}
              onChange={(event) => update('sellingPrice', event.target.value)}
              required
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label={dictionary.product.openingStock}
            htmlFor="openingStock"
            error={fieldErrors.openingStock?.[0]}
          >
            <Input
              id="openingStock"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              value={form.openingStock}
              onChange={(event) => update('openingStock', event.target.value)}
            />
          </Field>

          <Field
            label={dictionary.product.lowStockThreshold}
            htmlFor="lowStockThreshold"
            error={fieldErrors.lowStockThreshold?.[0]}
          >
            <Input
              id="lowStockThreshold"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              value={form.lowStockThreshold}
              onChange={(event) => update('lowStockThreshold', event.target.value)}
            />
          </Field>
        </div>

        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
        </Button>
      </Card>
    </form>
  );
}
