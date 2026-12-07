'use client';

import { useState, type FormEvent } from 'react';

import { QuantityInput, quantityValue } from '@/components/shared/quantity-input';
import { Button, Card, Field, Input } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { PRODUCT_UNITS, subdivisionFor } from '@/lib/quantity';
import { useDictionary } from '@/locales/provider';

/**
 * Product form.
 *
 * The same fields are used to add a product and to edit one, so the two
 * screens cannot drift apart. The SKU and the opening stock only exist when
 * the product is created: a SKU identifies the product for good, and stock
 * only ever moves through a stock adjustment so the history stays complete.
 */

interface CategorySummary {
  id: string;
  name: string;
  status: 'active' | 'archived';
}

interface CategoriesResponse {
  items: CategorySummary[];
}

/** The categories available to pick from, including the one already set. */
function useCategories() {
  const { data } = useQuery<CategoriesResponse>(
    (signal) => api.get<CategoriesResponse>('/api/categories?status=all&limit=100', { signal }),
    [],
  );

  return data?.items ?? [];
}

export interface ProductFormValues {
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  unit: string;
  purchaseCost: string;
  sellingPrice: string;
  openingStock: string;
  openingStockSub: string;
  lowStockThreshold: string;
  lowStockThresholdSub: string;
}

export interface ProductFormProps {
  /** The product being edited, or null when a new product is being added. */
  product?: {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    categoryId?: string | null;
    unit: string;
    purchaseCostMinor: number;
    sellingPriceMinor: number;
    lowStockThreshold: number;
  } | null;
  /** Called after the product is saved. */
  onSaved?: (productId: string) => void | Promise<void>;
  /** Called when the form is cancelled. */
  onCancel?: () => void;
  /** Heading shown above the form. */
  title: string;
  /** Extra hint shown under the heading. */
  hint?: string;
  /** Submit button label. */
  submitLabel: string;
}

const EMPTY_VALUES: ProductFormValues = {
  name: '',
  sku: '',
  barcode: '',
  categoryId: '',
  unit: 'piece',
  purchaseCost: '',
  sellingPrice: '',
  openingStock: '',
  openingStockSub: '',
  lowStockThreshold: '',
  lowStockThresholdSub: '',
};

export function ProductForm({
  product = null,
  onSaved,
  onCancel,
  title,
  hint,
  submitLabel,
}: ProductFormProps) {
  const dictionary = useDictionary();
  const isEditing = Boolean(product);

  const [form, setForm] = useState<ProductFormValues>(() =>
    product
      ? {
          name: product.name,
          sku: product.sku,
          barcode: product.barcode ?? '',
          categoryId: product.categoryId ?? '',
          unit: product.unit,
          purchaseCost: (product.purchaseCostMinor / 100).toFixed(2),
          sellingPrice: (product.sellingPriceMinor / 100).toFixed(2),
          openingStock: '',
          openingStockSub: '',
          // The threshold is stored scaled by a thousand, like the stock.
          lowStockThreshold: String(product.lowStockThreshold / 1000),
          lowStockThresholdSub: '',
        }
      : EMPTY_VALUES,
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const categories = useCategories();

  function update(field: keyof ProductFormValues, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  // A unit such as "kg" or "feet" is entered together with its smaller unit.
  const subdivision = subdivisionFor(form.unit);
  const subUnitLabel = subdivision
    ? dictionary.units[subdivision.unit as keyof typeof dictionary.units]
    : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      // The smaller unit is folded into the larger one, so "5 kg 300 g" is
      // sent as "5.3" with the unit "kg".
      const openingStock = quantityValue(form.openingStock, form.openingStockSub, form.unit);
      const lowStockThreshold = quantityValue(
        form.lowStockThreshold,
        form.lowStockThresholdSub,
        form.unit,
      );

      const shared = {
        name: form.name,
        barcode: form.barcode || null,
        categoryId: form.categoryId || null,
        unit: form.unit,
        // The client parses the decimal amount into integer poisha.
        purchaseCostMinor: Math.round(Number.parseFloat(form.purchaseCost || '0') * 100),
        sellingPriceMinor: Math.round(Number.parseFloat(form.sellingPrice || '0') * 100),
        lowStockThreshold: lowStockThreshold
          ? Number.parseFloat(lowStockThreshold)
          : undefined,
      };

      if (product) {
        const updated = await api.patch<{ id: string }>(`/api/products/${product.id}`, shared);
        await onSaved?.(updated?.id ?? product.id);
      } else {
        const created = await api.post<{ id: string }>(
          '/api/products',
          {
            ...shared,
            sku: form.sku,
            // An empty opening stock is left out rather than sent as null.
            ...(openingStock ? { openingStock } : {}),
          },
          { idempotencyKey: newIdempotencyKey() },
        );
        await onSaved?.(created?.id ?? '');
      }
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

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      </div>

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
              disabled={isEditing}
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

        <Field
          label={dictionary.category.title}
          htmlFor="categoryId"
          error={fieldErrors.categoryId?.[0]}
          hint={dictionary.common.optional}
        >
          <select
            id="categoryId"
            value={form.categoryId}
            onChange={(event) => update('categoryId', event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">{dictionary.category.noCategory}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
                {category.status === 'archived' ? ` (${dictionary.category.archived})` : ''}
              </option>
            ))}
          </select>
        </Field>

        <Field label={dictionary.product.unit} htmlFor="unit" required>
          <select
            id="unit"
            value={form.unit}
            onChange={(event) => update('unit', event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            {PRODUCT_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {dictionary.units[unit]}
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
          {isEditing ? null : (
            <QuantityInput
              unit={form.unit}
              unitLabel={dictionary.units[form.unit as keyof typeof dictionary.units]}
              subUnitLabel={subUnitLabel}
              id="openingStock"
              label={dictionary.product.openingStock}
              value={form.openingStock}
              subValue={form.openingStockSub}
              onValueChange={(value) => update('openingStock', value)}
              onSubValueChange={(value) => update('openingStockSub', value)}
              error={fieldErrors.openingStock?.[0]}
            />
          )}

          <QuantityInput
            unit={form.unit}
            unitLabel={dictionary.units[form.unit as keyof typeof dictionary.units]}
            subUnitLabel={subUnitLabel}
            id="lowStockThreshold"
            label={dictionary.product.lowStockThreshold}
            value={form.lowStockThreshold}
            subValue={form.lowStockThresholdSub}
            onValueChange={(value) => update('lowStockThreshold', value)}
            onSubValueChange={(value) => update('lowStockThresholdSub', value)}
            error={fieldErrors.lowStockThreshold?.[0]}
          />
        </div>

        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? dictionary.common.loading : submitLabel}
          </Button>

          {onCancel ? (
            <Button type="button" variant="outline" size="lg" onClick={onCancel}>
              {dictionary.actions.cancel}
            </Button>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
