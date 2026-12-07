'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState, type FormEvent } from 'react';

import { LowStockIndicator, StatusChip } from '@/components/shared/financial';
import { QuantityInput, quantityValue } from '@/components/shared/quantity-input';
import { Button, Card, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { formatMoney, formatQuantity } from '@/lib/format';
import { subdivisionFor } from '@/lib/quantity';
import { useDictionary } from '@/locales/provider';

interface ProductRecord {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  purchaseCostMinor: number;
  sellingPriceMinor: number;
  stockQuantity: number;
  lowStockThreshold: number;
  inventoryValueMinor: number;
  averageCostMinor: number;
  isArchived: boolean;
  categoryId: { _id: unknown; name: string } | null;
}

interface MovementRecord {
  id: string;
  type: string;
  quantity: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCostMinor: number;
  valueInMinor: number;
  valueOutMinor: number;
  reason: string | null;
  businessDate: string;
  createdAt: string;
}

interface ProductDetailResponse {
  product: ProductRecord;
  movements: MovementRecord[];
  page: number;
  total: number;
  totalPages: number;
}

type Direction = 'in' | 'out';

/** Product detail with stock adjustment and the movement history. */
export default function ProductDetailPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();

  const [isAdjusting, setIsAdjusting] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [direction, setDirection] = useState<Direction>('in');
  const [quantity, setQuantity] = useState('');
  const [quantitySub, setQuantitySub] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery<ProductDetailResponse>(
    (signal) => api.get<ProductDetailResponse>(`/api/products/${productId}?limit=25`, { signal }),
    [productId],
  );

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (loadError) {
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm font-medium text-destructive">
          {loadError.message}
        </p>
      </Card>
    );
  }

  const { product, movements } = data;
  const isLow = product.stockQuantity <= product.lowStockThreshold;

  async function submitAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.post(
        `/api/products/${productId}/adjustments`,
        {
          direction,
          quantity: quantityValue(quantity, quantitySub, product?.unit ?? ''),
          reason,
          notes: notes || null,
        },
        { idempotencyKey: newIdempotencyKey() },
      );
      setIsAdjusting(false);
      setQuantity('');
      setQuantitySub('');
      setReason('');
      setNotes('');
      await refetch();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitArchive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.delete(`/api/products/${productId}`);
      setIsArchiving(false);
      router.push('/products');
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
      setIsSubmitting(false);
    }
  }

  async function submitRestore() {
    setError(null);
    setIsSubmitting(true);

    try {
      await api.patch(`/api/products/${productId}`, { isArchived: false });
      await refetch();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/products" className="text-xs font-medium text-muted-foreground">
            ← {dictionary.nav.products}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
          <p className="text-sm text-muted-foreground">
            {product.sku ? product.sku : ''}
            {product.sku && product.categoryId ? ' · ' : ''}
            {product.categoryId ? product.categoryId.name : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {product.isArchived ? (
            <StatusChip kind="cancelled" label={dictionary.product.archived} />
          ) : isLow ? (
            <LowStockIndicator
              quantity={product.stockQuantity}
              threshold={product.lowStockThreshold}
              unit={product.unit}
            />
          ) : null}
        </div>
      </header>

      {product.isArchived ? (
        <Card className="flex flex-col gap-3 border-warning/30">
          <p className="text-sm text-muted-foreground">{dictionary.product.restoreHint}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex gap-2">
            <Button type="button" disabled={isSubmitting} onClick={submitRestore}>
              {dictionary.product.restoreProduct}
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="flex flex-col gap-1 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {dictionary.product.stock}
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatQuantity(product.stockQuantity, 'en')}{' '}
            <span className="text-base font-normal text-muted-foreground">{product.unit}</span>
          </p>
        </Card>

        <Card className="flex flex-col gap-1 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {dictionary.product.sellingPrice}
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatMoney(product.sellingPriceMinor, 'en')}
          </p>
        </Card>

        <Card className="flex flex-col gap-1 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {dictionary.product.purchaseCost}
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatMoney(product.purchaseCostMinor, 'en')}
          </p>
        </Card>

        <Card className="flex flex-col gap-1 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {dictionary.inventory.stockValue}
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatMoney(product.inventoryValueMinor, 'en')}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {product.isArchived ? null : (
          <Button size="sm" onClick={() => setIsAdjusting((open) => !open)}>
            {dictionary.actions.adjustStock}
          </Button>
        )}

        {product.isArchived ? null : (
          <>
            <Link href={`/products/${productId}/edit`}>
              <Button size="sm" variant="outline">
                {dictionary.actions.edit}
              </Button>
            </Link>

            <Button size="sm" variant="outline" onClick={() => setIsArchiving(true)}>
              {dictionary.actions.delete}
            </Button>
          </>
        )}
      </div>

      {isArchiving ? (
        <Card className="flex flex-col gap-3 border-destructive/30">
          <h2 className="text-base font-semibold">{dictionary.product.archiveTitle}</h2>
          <p className="text-sm text-muted-foreground">{dictionary.product.archiveWarning}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitArchive}>
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={isSubmitting}>
                {dictionary.product.archiveConfirm}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setIsArchiving(false)}>
                {dictionary.actions.cancel}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {isAdjusting ? (
        <Card className="flex flex-col gap-3">
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitAdjustment}>
            <div
              role="group"
              aria-label={dictionary.actions.adjustStock}
              className="grid grid-cols-2 gap-2"
            >
              {(['in', 'out'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={direction === option}
                  onClick={() => setDirection(option)}
                  className={
                    direction === option
                      ? 'h-11 rounded-lg bg-primary-soft text-sm font-medium text-primary-strong ring-1 ring-primary'
                      : 'h-11 rounded-lg border border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted'
                  }
                >
                  {option === 'in' ? dictionary.inventory.increase : dictionary.inventory.decrease}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <QuantityInput
                unit={product?.unit ?? ''}
                unitLabel={dictionary.units[(product?.unit ?? 'piece') as keyof typeof dictionary.units]}
                subUnitLabel={
                  product && subdivisionFor(product.unit)
                    ? dictionary.units[
                        subdivisionFor(product.unit)!.unit as keyof typeof dictionary.units
                      ]
                    : undefined
                }
                id="adjust-quantity"
                label={dictionary.sale.quantity}
                value={quantity}
                subValue={quantitySub}
                onValueChange={setQuantity}
                onSubValueChange={setQuantitySub}
                required
              />

              <Field label={dictionary.sale.reason} htmlFor="adjust-reason" required>
                <Input
                  id="adjust-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  required
                />
              </Field>
            </div>

            <Field label={dictionary.product.notes} htmlFor="adjust-notes">
              <Textarea
                id="adjust-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </Field>

            <div className="flex gap-2">
              <Button type="submit" disabled={isSubmitting || !quantity || !reason.trim()}>
                {dictionary.actions.save}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setIsAdjusting(false)}>
                {dictionary.actions.cancel}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card className="flex flex-col gap-2 p-0">
        <p className="px-4 pt-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {dictionary.inventory.movements}
        </p>

        {movements.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">{dictionary.inventory.noMovements}</p>
        ) : (
          <ul className="divide-y divide-border">
            {movements.map((movement) => (
              <li key={movement.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{movement.type}</p>
                  <p className="text-xs text-muted-foreground">
                    {String(movement.businessDate).slice(0, 10)}
                    {movement.reason ? ` · ${movement.reason}` : ''}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={
                      movement.quantity >= 0
                        ? 'text-sm font-semibold tabular-nums text-success'
                        : 'text-sm font-semibold tabular-nums text-destructive'
                    }
                  >
                    {movement.quantity >= 0 ? '+' : '−'}
                    {formatQuantity(Math.abs(movement.quantity), 'en')}
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {formatQuantity(movement.quantityAfter, 'en')}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
