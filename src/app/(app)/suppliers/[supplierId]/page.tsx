'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState, type FormEvent } from 'react';

import { BalanceSummary, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface SupplierLedgerEntry {
  id: string;
  businessDate: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  balanceAfterMinor: number;
  entryType: string;
  notes: string | null;
}

interface SupplierLedgerView {
  supplier: {
    id: string;
    name: string;
    phone: string;
    outstandingBalanceMinor: number;
    totalPurchasedMinor: number;
    totalPaidMinor: number;
    isArchived: boolean;
  };
  entries: SupplierLedgerEntry[];
  page: number;
  total: number;
  totalPages: number;
}

/** Supplier ledger with the edit, archive and restore actions. */
export default function SupplierLedgerPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();

  const [isArchiving, setIsArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery<SupplierLedgerView>(
    (signal) => api.get<SupplierLedgerView>(`/api/suppliers/${supplierId}/ledger`, { signal }),
    [supplierId],
  );

  async function submitArchive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.delete(`/api/suppliers/${supplierId}`);
      setIsArchiving(false);
      router.push('/suppliers');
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
      await api.patch(`/api/suppliers/${supplierId}`, { isArchived: false });
      await refetch();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    } finally {
      setIsSubmitting(false);
    }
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

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const { supplier, entries } = data;

  return (
    <div className="flex flex-col gap-4">
      <BalanceSummary
        name={supplier.name}
        phone={supplier.phone}
        outstandingLabel={dictionary.purchase.payable}
        outstandingMinor={supplier.outstandingBalanceMinor}
        secondary={[
          { label: dictionary.ledger.totalBilled, valueMinor: supplier.totalPurchasedMinor },
          { label: dictionary.ledger.totalPaid, valueMinor: supplier.totalPaidMinor },
        ]}
        actions={
          <Link
            href={`/payments/new?supplierId=${supplierId}`}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            {dictionary.actions.paySupplier}
          </Link>
        }
      />

      {supplier.isArchived ? (
        <Card className="flex flex-col gap-3 border-warning/30">
          <p className="text-sm text-muted-foreground">{dictionary.supplier.restoreHint}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex gap-2">
            <Button type="button" disabled={isSubmitting} onClick={submitRestore}>
              {dictionary.supplier.restoreSupplier}
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {supplier.isArchived ? (
          <StatusChip kind="cancelled" label={dictionary.supplier.archived} />
        ) : null}

        {supplier.isArchived ? null : (
          <>
            <Link href={`/suppliers/${supplierId}/edit`}>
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
          <h2 className="text-base font-semibold">{dictionary.supplier.archiveTitle}</h2>
          <p className="text-sm text-muted-foreground">{dictionary.supplier.archiveWarning}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitArchive}>
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={isSubmitting}>
                {dictionary.supplier.archiveConfirm}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setIsArchiving(false)}>
                {dictionary.actions.cancel}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card className="overflow-hidden p-0">
        {entries.length === 0 ? (
          <div className="p-4">
            <EmptyState title={dictionary.ledger.title} />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{entry.notes ?? entry.entryType}</p>
                  <p className="text-xs text-muted-foreground">{entry.businessDate}</p>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <StatusChip
                    kind={entry.direction === 'credit' ? 'credit' : 'paid'}
                    label={entry.direction === 'credit' ? dictionary.ledger.debit : dictionary.ledger.credit}
                  />
                  <span
                    className={
                      entry.direction === 'credit'
                        ? 'text-sm font-semibold tabular-nums text-info'
                        : 'text-sm font-semibold tabular-nums text-success'
                    }
                  >
                    {formatMoney(entry.amountMinor, 'en')}
                  </span>
                  <span className="hidden w-24 text-right text-sm tabular-nums text-muted-foreground sm:block">
                    {formatMoney(entry.balanceAfterMinor, 'en')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="flex justify-end">
        <Link href={`/suppliers/${supplierId}/statement`}>
          <Button variant="outline" size="sm">
            {dictionary.actions.viewStatement}
          </Button>
        </Link>
      </div>
    </div>
  );
}
