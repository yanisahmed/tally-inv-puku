'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState, type FormEvent } from 'react';

import { BalanceSummary, StatusChip } from '@/components/shared/financial';
import { ShareAccountButton } from '@/components/shared/share-account-button';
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
  sourceType: string;
  sourceDocumentId: string;
  notes: string | null;
}

interface SaleActivity {
  id: string;
  saleNumber: string;
  businessDate: string;
  paymentMode: 'cash' | 'partial' | 'credit';
  status: string;
  totalMinor: number;
  paidMinor: number;
  receivableMinor: number;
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

interface SaleActivityView {
  items: SaleActivity[];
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

  // The ledger only carries what the customer still owes, so the full history
  // of the account is read from the sales as well.
  const { data: activity } = useQuery<SaleActivityView>(
    (signal) => api.get<SaleActivityView>(`/api/customers/${customerId}/sales`, { signal }),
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

  // The newest sales first, so the activity list reads like a history.
  const activityItems = [...(activity?.items ?? [])].sort((a, b) =>
    a.businessDate === b.businessDate
      ? b.saleNumber.localeCompare(a.saleNumber)
      : b.businessDate.localeCompare(a.businessDate),
  );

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
            <ShareAccountButton kind="customer" id={customerId} />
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
            {entries.map((entry) => {
              // A sale entry points at the sale, so the row opens the full
              // details of that sale.
              const href =
                entry.sourceType === 'sale' ? `/sales/${entry.sourceDocumentId}` : null;

              const content = (
                <>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {entry.notes ?? entry.entryType}
                    </p>
                    <p className="text-xs text-muted-foreground">{entry.businessDate}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <StatusChip
                      kind={entry.direction === 'debit' ? 'credit' : 'paid'}
                      label={
                        entry.direction === 'debit'
                          ? dictionary.ledger.debit
                          : dictionary.ledger.credit
                      }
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
                </>
              );

              return (
                <li key={entry.id} className="px-4 py-3">
                  {href ? (
                    <Link
                      href={href}
                      className="flex items-center justify-between gap-3 rounded-lg transition-colors hover:bg-surface-muted"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="flex items-center justify-between gap-3">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold tracking-tight">{dictionary.customer.activity}</h2>
          <Link href={`/sales?customerId=${customerId}`} className="text-xs font-medium text-primary">
            {dictionary.customer.viewAllSales}
          </Link>
        </div>

        {activityItems.length === 0 ? (
          <div className="p-4">
            <EmptyState title={dictionary.customer.noSales} />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {activityItems.map((sale) => (
              <li key={sale.id} className="px-4 py-3">
                <Link
                  href={`/sales/${sale.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{sale.saleNumber}</p>
                    <p className="text-xs text-muted-foreground">{sale.businessDate}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <StatusChip
                      kind={
                        sale.status === 'cancelled'
                          ? 'cancelled'
                          : sale.status === 'returned' || sale.status === 'partially_returned'
                            ? 'returned'
                            : sale.receivableMinor > 0
                              ? sale.paidMinor > 0
                                ? 'partial'
                                : 'credit'
                              : 'paid'
                      }
                      label={dictionary.sale[sale.paymentMode]}
                    />
                    <span className="text-sm font-semibold tabular-nums">
                      {formatMoney(sale.totalMinor, 'en')}
                    </span>
                  </div>
                </Link>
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
