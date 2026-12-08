'use client';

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
  sellingPriceMinor: number;
  stockQuantity: number;
}

interface ProductsResponse {
  items: ProductSummary[];
}

interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
}

interface CustomersResponse {
  items: CustomerSummary[];
}

interface SaleLine {
  productId: string;
  name: string;
  unit: string;
  quantity: string;
  /** The smaller unit of the product, e.g. "gram" for a product in "kg". */
  quantitySub: string;
  unitPriceMinor: number;
  discountMinor: number;
}

type PaymentMode = 'cash' | 'partial' | 'credit';

const QUANTITY_SCALE = 1000;

/** Convert a decimal quantity string into the scaled integer used by the API. */
function toScaledQuantity(value: string): number {
  const parsed = Number.parseFloat(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return Math.round(parsed * QUANTITY_SCALE);
}

/**
 * Quick-sale entry.
 *
 * The flow is search → pick → quantity → add → payment, which keeps a cash
 * sale completable in a few taps on a phone.
 */
export default function NewSalePage() {
  const dictionary = useDictionary();

  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  // The chosen customer record, or empty for a walk-in customer.
  const [customerId, setCustomerId] = useState('');
  // The name of a walk-in customer, used when there is no customer record.
  const [walkInName, setWalkInName] = useState('');
  const [paidMinor, setPaidMinor] = useState('');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPosted, setIsPosted] = useState(false);

  const productsQuery = useQuery<ProductsResponse>(
    (signal) =>
      api.get<ProductsResponse>(`/api/products?limit=25&search=${encodeURIComponent(search)}`, {
        signal,
      }),
    [search],
  );

  const customersQuery = useQuery<CustomersResponse>(
    (signal) => api.get<CustomersResponse>('/api/customers?limit=50', { signal }),
    [],
  );

  const products = productsQuery.data?.items ?? [];

  const totals = useMemo(() => {
    let subtotalMinor = 0;
    let discountMinor = 0;

    for (const line of lines) {
      // The smaller unit is folded into the larger one before pricing, so the
      // total matches the quantity that is sent to the API.
      const quantity = quantityValue(line.quantity, line.quantitySub, line.unit);
      const scaled = toScaledQuantity(quantity);
      subtotalMinor += Math.round((line.unitPriceMinor * scaled) / QUANTITY_SCALE);
      discountMinor += line.discountMinor;
    }

    const totalMinor = Math.max(subtotalMinor - discountMinor, 0);
    const paid = paymentMode === 'cash' ? totalMinor : Number.parseInt(paidMinor || '0', 10) || 0;

    return {
      subtotalMinor,
      discountMinor,
      totalMinor,
      paidMinor: paid,
      dueMinor: Math.max(totalMinor - paid, 0),
    };
  }, [lines, paymentMode, paidMinor]);

  function addProduct(product: ProductSummary) {
    setLines((current) => {
      const existing = current.find((line) => line.productId === product.id);

      if (existing) {
        return current.map((line) =>
          line.productId === product.id
            ? { ...line, quantity: String((Number.parseFloat(line.quantity) || 0) + 1) }
            : line,
        );
      }

      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          quantity: '1',
          quantitySub: '',
          unitPriceMinor: product.sellingPriceMinor,
          discountMinor: 0,
        },
      ];
    });
  }

  function updateLine(productId: string, patch: Partial<SaleLine>) {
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

    // A customer is required for a credit or partial sale, because the money
    // is owed by somebody.
    if (paymentMode !== 'cash' && !customerId) {
      setFormError(dictionary.sale.customerRequired);
      return;
    }

    // A walk-in customer has no record. The name is optional, because the
    // merchant may not know it, but it is kept on the sale when given.
    const isWalkIn = customerId === '';

    setIsSubmitting(true);

    try {
      await api.post(
        '/api/sales',
        {
          paymentMode,
          paymentMethod: paymentMode === 'credit' ? null : 'cash',
          customerId: customerId || null,
          customerName: isWalkIn ? walkInName.trim() || null : null,
          paidMinor: totals.paidMinor,
          notes: notes || null,
          lines: lines.map((line) => ({
            productId: line.productId,
            quantity: quantityValue(line.quantity, line.quantitySub, line.unit),
            unitPriceMinor: line.unitPriceMinor,
            discountMinor: line.discountMinor,
          })),
        },
        { idempotencyKey: newIdempotencyKey() },
      );

      setIsPosted(true);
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

  if (isPosted) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <span aria-hidden="true" className="text-4xl text-success">
          ✓
        </span>
        <h1 className="text-lg font-semibold">{dictionary.actions.newSale}</h1>
        <p className="text-sm text-muted-foreground">{formatMoney(totals.totalMinor, 'en')}</p>
        <Button onClick={() => {
          setIsPosted(false);
          setLines([]);
          setPaidMinor('');
          setNotes('');
        }}>
          {dictionary.actions.newSale}
        </Button>
      </Card>
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.sale.title}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-3">
        <Field label={dictionary.sale.customer} htmlFor="customer">
          <select
            id="customer"
            value={customerId}
            onChange={(event) => {
              setCustomerId(event.target.value);
              setFieldErrors((current) => ({ ...current, customerId: [] }));
            }}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">{dictionary.sale.walkInCustomer}</option>
            {customersQuery.data?.items.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} · {customer.phone} · {formatMoney(customer.outstandingBalanceMinor, 'en')}
              </option>
            ))}
          </select>
        </Field>

        {customerId === '' ? (
          <Field
            label={dictionary.sale.customerName}
            htmlFor="customer-name"
            error={fieldErrors.customerName?.[0]}
          >
            <Input
              id="customer-name"
              value={walkInName}
              onChange={(event) => setWalkInName(event.target.value)}
              placeholder={dictionary.sale.customerNameOptional}
            />
          </Field>
        ) : null}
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
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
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
                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums">{formatMoney(product.sellingPriceMinor, 'en')}</span>
                    <span className="text-xs text-muted-foreground">
                      {dictionary.sale.availableStock}: {(product.stockQuantity / QUANTITY_SCALE).toFixed(2)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-semibold tracking-tight">{dictionary.sale.title}</h2>

        {lines.length === 0 ? (
          <EmptyState title={dictionary.sale.emptyCart} description={dictionary.sale.emptyCartHint} />
        ) : (
          <ul className="flex flex-col gap-3">
            {lines.map((line) => (
              <li key={line.productId} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{line.name}</p>
                    <p className="text-xs text-muted-foreground">{formatMoney(line.unitPriceMinor, 'en')}</p>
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

                  <Field label={dictionary.sale.discount} htmlFor={`disc-${line.productId}`}>
                    <Input
                      id={`disc-${line.productId}`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="0.01"
                      value={line.discountMinor / 100}
                      onChange={(event) =>
                        updateLine(line.productId, {
                          discountMinor: Math.round(Number.parseFloat(event.target.value || '0') * 100),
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
        <h2 className="text-base font-semibold tracking-tight">{dictionary.sale.paymentMode}</h2>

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
          subtotalMinor={totals.subtotalMinor}
          discountMinor={totals.discountMinor}
          totalMinor={totals.totalMinor}
          paidMinor={totals.paidMinor}
          dueMinor={totals.dueMinor}
        />

        <Button type="submit" size="lg" disabled={isSubmitting || lines.length === 0}>
          {isSubmitting
            ? dictionary.common.loading
            : paymentMode === 'cash'
              ? dictionary.actions.completeCashSale
              : paymentMode === 'credit'
                ? dictionary.actions.saveCreditSale
                : dictionary.actions.savePartialSale}
        </Button>
      </Card>
    </form>
  );
}
