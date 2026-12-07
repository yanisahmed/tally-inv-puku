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

interface LedgerEntry {
  id: string;
  businessDate: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  balanceAfterMinor: number;
  entryType: string;
  notes: string | null;
}

interface CustomerLedgerView {
  customer: {
    id: string;
    name: string;
    phone: string;
    address: string | null;
    notes: string | null;
    outstandingBalanceMinor: number;
    totalBilledMinor: number;
    totalPaidMinor: number;
    isArchived: boolean;
  };
  entries: LedgerEntry[];
  page: number;
  total: number;
  totalPages: number;
}

/** Customer ledger with the edit, archive and restore actions. */
export default function CustomerLedgerPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();

  const [isArchiving, setIsArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, error: loadError, isLoading, refetch } = useQuery<CustomerLedgerView>(
    (signal) => api.get<CustomerLedgerView>(`/api/customers/${customerId}/ledger`, { signal }),
    [customerId],
  );

  async function submitArchive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.delete(`/api/customers/${customerId}`);
      setIsArchiving(false);
      router.push('/customers');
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
      await api.patch(`/api/customers/${customerId}`, { isArchived: false });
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

  const { customer, entries } = data;

  return (
    <div className="flex flex-col gap-4">
      <BalanceSummary
        name={customer.name}
        phone={customer.phone}
        outstandingLabel={dictionary.ledger.outstanding}
        outstandingMinor={customer.outstandingBalanceMinor}
        secondary={[
          { label: dictionary.ledger.totalBilled, valueMinor: customer.totalBilledMinor },
          { label: dictionary.ledger.totalPaid, valueMinor: customer.totalPaidMinor },
        ]}
        actions={
          <>
            <Link
              href={`/payments/new?customerId=${customerId}`}
              className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              {dictionary.actions.recordPayment}
            </Link>
            <Link
              href={`/sales/new?customerId=${customerId}`}
              className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-medium"
            >
              {dictionary.actions.newSale}
            </Link>
          </>
        }
      />

      {customer.isArchived ? (
        <Card className="flex flex-col gap-3 border-warning/30">
          <p className="text-sm text-muted-foreground">{dictionary.customer.restoreHint}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex gap-2">
            <Button type="button" disabled={isSubmitting} onClick={submitRestore}>
              {dictionary.customer.restoreCustomer}
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {customer.isArchived ? (
          <StatusChip kind="cancelled" label={dictionary.customer.archived} />
        ) : null}

        {customer.isArchived ? null : (
          <>
            <Link href={`/customers/${customerId}/edit`}>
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
          <h2 className="text-base font-semibold">{dictionary.customer.archiveTitle}</h2>
          <p className="text-sm text-muted-foreground">{dictionary.customer.archiveWarning}</p>

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <form className="flex flex-col gap-3" onSubmit={submitArchive}>
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={isSubmitting}>
                {dictionary.customer.archiveConfirm}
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
                  <p className="truncate text-sm font-medium">
                    {entry.notes ?? entry.entryType}
                  </p>
                  <p className="text-xs text-muted-foreground">{entry.businessDate}</p>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <StatusChip
                    kind={entry.direction === 'debit' ? 'credit' : 'paid'}
                    label={entry.direction === 'debit' ? dictionary.ledger.debit : dictionary.ledger.credit}
                  />
                  <span
                    className={
                      entry.direction === 'debit'
                        ? 'text-sm font-semibold tabular-nums text-warning'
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
        <Link href={`/customers/${customerId}/statement`}>
          <Button variant="outline" size="sm">
            {dictionary.actions.viewStatement}
          </Button>
        </Link>
      </div>
    </div>
  );
}
