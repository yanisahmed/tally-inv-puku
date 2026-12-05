'use client';

import Link from 'next/link';
import { use, useState, type FormEvent } from 'react';

import { StatusChip, TransactionTotals } from '@/components/shared/financial';
import { Button, Card, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { formatMoney, formatQuantity } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface PurchaseLine {
  productId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  unitSnapshot: string;
  quantity: number;
  unitCostMinor: number;
  discountMinor: number;
  lineTotalMinor: number;
  returnedQuantity: number;
}

interface PurchaseRecord {
  id: string;
  purchaseNumber: string;
  status: string;
  businessDate: string;
  supplierId: string;
  paymentMode: string;
  paymentMethod: string | null;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  paidMinor: number;
  payableMinor: number;
  notes: string | null;
  sourceType: string;
  lines: PurchaseLine[];
}

interface PurchaseDetailResponse {
  purchase: PurchaseRecord;
  supplier: { name: string; phone: string } | null;
  payment: { amountMinor: number; method: string } | null;
  linkedDocuments: Array<{
    purchaseNumber: string;
    status: string;
    sourceType: string;
    totalMinor: number;
    reason: string | null;
  }>;
}

type Dialog = 'none' | 'cancel' | 'return';

/** Purchase detail with cancel and return actions. */
export default function PurchaseDetailPage({
  params,
}: {
  params: Promise<{ purchaseId: string }>;
}) {
  const { purchaseId } = use(params);
  const dictionary = useDictionary();

  const [dialog, setDialog] = useState<Dialog>('none');
  const [reason, setReason] = useState('');
  const [returnQuantities, setReturnQuantities] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery<PurchaseDetailResponse>(
    (signal) => api.get<PurchaseDetailResponse>(`/api/purchases/${purchaseId}`, { signal }),
    [purchaseId],
  );

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-24" />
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

  const { purchase, supplier, payment, linkedDocuments } = data;
  const isCancelled = purchase.status === 'cancelled';
  const isFullyReturned = purchase.status === 'returned';
  const canReturn = !isCancelled && !isFullyReturned;

  async function submitCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.post(`/api/purchases/${purchaseId}/cancel`, { reason });
      setDialog('none');
      setReason('');
      await refetch();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const lines = purchase.lines
      .map((line, index) => ({
        purchaseLineId: `${purchase.id}:${index}`,
        quantity: returnQuantities[index] ?? '0',
      }))
      .filter((line) => Number.parseFloat(line.quantity) > 0);

    if (lines.length === 0) {
      setError(dictionary.sale.emptyCart);
      return;
    }

    setIsSubmitting(true);

    try {
      await api.post(
        `/api/purchases/${purchaseId}/returns`,
        { reason, lines },
        { idempotencyKey: newIdempotencyKey() },
      );
      setDialog('none');
      setReason('');
      setReturnQuantities({});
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
          <Link href="/purchases" className="text-xs font-medium text-muted-foreground">
            ← {dictionary.nav.purchases}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{purchase.purchaseNumber}</h1>
          <p className="text-sm text-muted-foreground">
            {String(purchase.businessDate).slice(0, 10)}
          </p>
        </div>

        <StatusChip
          kind={
            isCancelled
              ? 'cancelled'
              : isFullyReturned
                ? 'returned'
                : purchase.status === 'partially_returned'
                  ? 'returned'
                  : purchase.payableMinor > 0
                    ? purchase.paidMinor > 0
                      ? 'partial'
                      : 'credit'
                    : 'paid'
          }
        />
      </header>

      <Card className="flex flex-col gap-4">
        {supplier ? (
          <div className="text-sm">
            <span className="text-muted-foreground">{supplier.name}</span>{' '}
            <span className="tabular-nums text-muted-foreground">{supplier.phone}</span>
          </div>
        ) : null}

        <ul className="divide-y divide-border border-t border-border">
          {purchase.lines.map((line, index) => (
            <li key={`${line.productId}-${index}`} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{line.productNameSnapshot}</p>
                <p className="text-xs text-muted-foreground">
                  {line.skuSnapshot} · {formatQuantity(line.quantity, 'en')} {line.unitSnapshot}
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums">
                  {formatMoney(line.lineTotalMinor, 'en')}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {formatMoney(line.unitCostMinor, 'en')}
                </p>
              </div>
            </li>
          ))}
        </ul>

        <TransactionTotals
          subtotalMinor={purchase.subtotalMinor}
          discountMinor={purchase.discountMinor}
          totalMinor={purchase.totalMinor}
          paidMinor={purchase.paidMinor}
          dueMinor={purchase.payableMinor}
        />

        {purchase.notes ? <p className="text-sm text-muted-foreground">{purchase.notes}</p> : null}

        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            {dictionary.actions.print}
          </Button>

          {canReturn ? (
            <Button variant="outline" size="sm" onClick={() => setDialog('return')}>
              {dictionary.actions.returnItems}
            </Button>
          ) : null}

          {!isCancelled ? (
            <Button variant="outline" size="sm" onClick={() => setDialog('cancel')}>
              {dictionary.actions.cancelPurchase}
            </Button>
          ) : null}
        </div>
      </Card>

      {linkedDocuments.length > 0 ? (
        <Card className="flex flex-col gap-2 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {dictionary.purchase.linkedDocuments}
          </p>
          <ul className="flex flex-col gap-1">
            {linkedDocuments.map((document) => (
              <li key={document.purchaseNumber} className="flex items-center justify-between gap-3 text-sm">
                <span>
                  {document.purchaseNumber}
                  {document.reason ? (
                    <span className="text-muted-foreground"> · {document.reason}</span>
                  ) : null}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {formatMoney(document.totalMinor, 'en')}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {payment ? (
        <p className="text-xs text-muted-foreground">
          {dictionary.sale.cashReceived}: {formatMoney(payment.amountMinor, 'en')} ({payment.method})
        </p>
      ) : null}

      {dialog === 'cancel' ? (
        <Card className="flex flex-col gap-3 border-destructive/30">
          <h2 className="text-base font-semibold">{dictionary.actions.cancelPurchase}</h2>
          <p className="text-sm text-muted-foreground">{dictionary.purchase.cancelWarning}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitCancel}>
            <Field label={dictionary.purchase.reason} htmlFor="cancel-reason" required>
              <Textarea
                id="cancel-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
            </Field>

            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={isSubmitting || !reason.trim()}>
                {dictionary.actions.confirmCancel}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDialog('none')}>
                {dictionary.actions.cancel}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {dialog === 'return' ? (
        <Card className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">{dictionary.actions.returnItems}</h2>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitReturn}>
            <ul className="flex flex-col gap-2">
              {purchase.lines.map((line, index) => {
                const remaining = line.quantity - (line.returnedQuantity ?? 0);

                return (
                  <li key={`${line.productId}-${index}`} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {line.productNameSnapshot}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {formatQuantity(remaining, 'en')} {line.unitSnapshot}
                    </span>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.001"
                      className="w-24"
                      aria-label={`${dictionary.sale.quantity} ${line.productNameSnapshot}`}
                      disabled={remaining <= 0}
                      value={returnQuantities[index] ?? ''}
                      onChange={(event) =>
                        setReturnQuantities((current) => ({
                          ...current,
                          [index]: event.target.value,
                        }))
                      }
                    />
                  </li>
                );
              })}
            </ul>

            <Field label={dictionary.purchase.reason} htmlFor="return-reason" required>
              <Textarea
                id="return-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
            </Field>

            <div className="flex gap-2">
              <Button type="submit" disabled={isSubmitting || !reason.trim()}>
                {dictionary.actions.confirmReturn}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDialog('none')}>
                {dictionary.actions.cancel}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
