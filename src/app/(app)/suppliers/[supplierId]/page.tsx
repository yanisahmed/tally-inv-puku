'use client';

import Link from 'next/link';
import { use } from 'react';

import { BalanceSummary, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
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
  };
  entries: SupplierLedgerEntry[];
  page: number;
  total: number;
  totalPages: number;
}

/** Supplier ledger. */
export default function SupplierLedgerPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = use(params);
  const dictionary = useDictionary();

  const { data, error, isLoading } = useQuery<SupplierLedgerView>(
    (signal) => api.get<SupplierLedgerView>(`/api/suppliers/${supplierId}/ledger`, { signal }),
    [supplierId],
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
        name={data.supplier.name}
        phone={data.supplier.phone}
        outstandingLabel={dictionary.purchase.payable}
        outstandingMinor={data.supplier.outstandingBalanceMinor}
        secondary={[
          { label: dictionary.ledger.totalBilled, valueMinor: data.supplier.totalPurchasedMinor },
          { label: dictionary.ledger.totalPaid, valueMinor: data.supplier.totalPaidMinor },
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
