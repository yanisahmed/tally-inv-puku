'use client';

import Link from 'next/link';
import { use } from 'react';

import { BalanceSummary, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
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
    outstandingBalanceMinor: number;
    totalBilledMinor: number;
    totalPaidMinor: number;
  };
  entries: LedgerEntry[];
  page: number;
  total: number;
  totalPages: number;
}

/** Customer ledger. */
export default function CustomerLedgerPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = use(params);
  const dictionary = useDictionary();

  const { data, error, isLoading } = useQuery<CustomerLedgerView>(
    (signal) => api.get<CustomerLedgerView>(`/api/customers/${customerId}/ledger`, { signal }),
    [customerId],
  );

  if (error) {
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm font-medium text-destructive">
          {error.message}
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

  return (
    <div className="flex flex-col gap-4">
      <BalanceSummary
        name={data.customer.name}
        phone={data.customer.phone}
        outstandingLabel={dictionary.ledger.outstanding}
        outstandingMinor={data.customer.outstandingBalanceMinor}
        secondary={[
          { label: dictionary.ledger.totalBilled, valueMinor: data.customer.totalBilledMinor },
          { label: dictionary.ledger.totalPaid, valueMinor: data.customer.totalPaidMinor },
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

      <Card className="overflow-hidden p-0">
        {data.entries.length === 0 ? (
          <div className="p-4">
            <EmptyState title={dictionary.ledger.title} />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data.entries.map((entry) => (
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
