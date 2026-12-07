'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';

import { TransactionTotals } from '@/components/shared/financial';
import { QuantityInput, quantityValue } from '@/components/shared/quantity-input';
import { Button, Card, EmptyState, Field, Input, Label, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { subdivisionFor } from '@/lib/quantity';
import { useDictionary } from '@/locales/provider';

interface ProductSummary {
  id: string;
  name: string;
  sku: string;
  unit: string;
  purchaseCostMinor: number;
  stockQuantity: number;
}

interface ProductsResponse {
  items: ProductSummary[];
}

interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
}

interface SuppliersResponse {
  items: SupplierSummary[];
}

interface PurchaseLine {
  productId: string;
  name: string;
  unit: string;
  quantity: string;
  /** The smaller unit of the product, e.g. "gram" for a product in "kg". */
  quantitySub: string;
  unitCostMinor: number;
}

type PaymentMode = 'cash' | 'partial' | 'credit';

const QUANTITY_SCALE = 1000;

function toScaledQuantity(value: string): number {
  const parsed = Number.parseFloat(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return Math.round(parsed * QUANTITY_SCALE);
}

/**
 * Purchase entry.
 *
 * Structurally parallel to the sale screen: search, add lines, choose the
 * supplier, then cash, partial or credit.
 */
export default function NewPurchasePage() {
  const dictionary = useDictionary();
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('credit');
  const [paidMinor, setPaidMinor] = useState('');
  const [notes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const productsQuery = useQuery<ProductsResponse>(
    (signal) =>
      api.get<ProductsResponse>(`/api/products?limit=25&search=${encodeURIComponent(search)}`, {
        signal,
      }),
    [search],
  );

  const suppliersQuery = useQuery<SuppliersResponse>(
    (signal) => api.get<SuppliersResponse>('/api/suppliers?limit=50', { signal }),
    [],
  );

  const products = productsQuery.data?.items ?? [];

  const totals = useMemo(() => {
    let totalMinor = 0;

    for (const line of lines) {
      const scaled = toScaledQuantity(quantityValue(line.quantity, line.quantitySub, line.unit));
      totalMinor += Math.round((line.unitCostMinor * scaled) / QUANTITY_SCALE);
    }

    const paid = paymentMode === 'credit' ? 0 : paymentMode === 'cash' ? totalMinor : Number.parseInt(paidMinor || '0', 10) || 0;

    return {
      totalMinor,
      paidMinor: paid,
      payableMinor: Math.max(totalMinor - paid, 0),
    };
  }, [lines, paymentMode, paidMinor]);

  function addProduct(product: ProductSummary) {
    setLines((current) => {
      if (current.some((line) => line.productId === product.id)) {
        return current;
      }

      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          quantity: '1',
          quantitySub: '',
          unitCostMinor: product.purchaseCostMinor,
        },
      ];
    });
  }

  function updateLine(productId: string, patch: Partial<PurchaseLine>) {
    setLines((current) =>
      current.map((line) => (line.productId === productId ? { ...line, ...patch } : line)),
    );
  }

  function removeLine(productId: string) {
    setLines((current) => current.filter((line) => line.productId !== productId));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    if (lines.length === 0) {
      setFormError(dictionary.sale.emptyCart);
      return;
    }

    if (!supplierId) {
      setFormError(dictionary.purchase.supplier);
      return;
    }

    setIsSubmitting(true);

    try {
      await api.post(
        '/api/purchases',
        {
          supplierId,
          paymentMode,
          paymentMethod: paymentMode === 'credit' ? null : 'cash',
          paidMinor: totals.paidMinor,
          notes: notes || null,
          lines: lines.map((line) => ({
            productId: line.productId,
            quantity: quantityValue(line.quantity, line.quantitySub, line.unit),
            unitCostMinor: line.unitCostMinor,
            discountMinor: 0,
          })),
        },
        { idempotencyKey: newIdempotencyKey() },
      );

      router.push('/purchases');
      router.refresh();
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
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.purchase.title}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-3">
        <Field label={dictionary.purchase.supplier} htmlFor="supplier" required>
          <select
            id="supplier"
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">—</option>
            {suppliersQuery.data?.items.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name} · {supplier.phone} · {formatMoney(supplier.outstandingBalanceMinor, 'en')}
              </option>
            ))}
          </select>
        </Field>
      </Card>

      <Card className="flex flex-col gap-3">
        <Label htmlFor="product-search">{dictionary.sale.searchProducts}</Label>
        <Input
          id="product-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={dictionary.sale.searchProducts}
        />

        {productsQuery.isLoading ? (
          <Skeleton className="h-24" />
        ) : products.length === 0 ? (
          <p className="text-sm text-muted-foreground">{dictionary.product.empty}</p>
        ) : (
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {products.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => addProduct(product)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-surface-muted"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{product.name}</span>
                    <span className="text-xs text-muted-foreground">{product.sku}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatMoney(product.purchaseCostMinor, 'en')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        {lines.length === 0 ? (
          <EmptyState title={dictionary.sale.emptyCart} description={dictionary.sale.emptyCartHint} />
        ) : (
          <ul className="flex flex-col gap-3">
            {lines.map((line) => (
              <li key={line.productId} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{line.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatMoney(line.unitCostMinor, 'en')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeLine(line.productId)}
                    aria-label={`${dictionary.actions.cancel} ${line.name}`}
                    className="h-8 min-h-8 px-2 text-xs"
                  >
                    ✕
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <QuantityInput
                    unit={line.unit}
                    unitLabel={dictionary.units[line.unit as keyof typeof dictionary.units]}
                    subUnitLabel={
                      subdivisionFor(line.unit)
                        ? dictionary.units[
                            subdivisionFor(line.unit)!.unit as keyof typeof dictionary.units
                          ]
                        : undefined
                    }
                    id={`qty-${line.productId}`}
                    label={dictionary.sale.quantity}
                    value={line.quantity}
                    subValue={line.quantitySub}
                    onValueChange={(value) => updateLine(line.productId, { quantity: value })}
                    onSubValueChange={(value) =>
                      updateLine(line.productId, { quantitySub: value })
                    }
                  />

                  <Field label={dictionary.purchase.unitCost} htmlFor={`cost-${line.productId}`}>
                    <Input
                      id={`cost-${line.productId}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={line.unitCostMinor / 100}
                      onChange={(event) =>
                        updateLine(line.productId, {
                          unitCostMinor: Math.round(Number.parseFloat(event.target.value || '0') * 100),
                        })
                      }
                    />
                  </Field>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <div role="group" aria-label={dictionary.sale.paymentMode} className="grid grid-cols-3 gap-2">
          {(['cash', 'partial', 'credit'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={paymentMode === mode}
              onClick={() => setPaymentMode(mode)}
              className={
                paymentMode === mode
                  ? 'h-11 rounded-lg bg-primary-soft text-sm font-medium text-primary-strong ring-1 ring-primary'
                  : 'h-11 rounded-lg border border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted'
              }
            >
              {dictionary.sale[mode]}
            </button>
          ))}
        </div>

        {paymentMode === 'partial' ? (
          <Field label={dictionary.sale.paid} htmlFor="paid" error={fieldErrors.paidMinor?.[0]}>
            <Input
              id="paid"
              type="number"
              inputMode="numeric"
              min="0"
              step="0.01"
              value={paidMinor}
              onChange={(event) => setPaidMinor(event.target.value)}
            />
          </Field>
        ) : null}

        <TransactionTotals
          subtotalMinor={totals.totalMinor}
          totalMinor={totals.totalMinor}
          paidMinor={totals.paidMinor}
          dueMinor={totals.payableMinor}
        />

        <Button type="submit" size="lg" disabled={isSubmitting || lines.length === 0 || !supplierId}>
          {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
        </Button>
      </Card>
    </form>
  );
}
