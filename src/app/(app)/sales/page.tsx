'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { StatusChip } from '@/components/shared/financial';
import { Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface SaleRecord {
  id: string;
  saleNumber: string;
  status: string;
  businessDate: Date;
  totalMinor: number;
  paidMinor: number;
  receivableMinor: number;
  paymentMode: string;
}

interface SalesResponse {
  items: SaleRecord[];
}

/** Sale history. */
export default function SalesPage() {
  const dictionary = useDictionary();
  const searchParams = useSearchParams();
  const customerId = searchParams.get('customerId') ?? '';

  const { data, error, isLoading } = useQuery<SalesResponse>(
    (signal) =>
      api.get<SalesResponse>(
        `/api/sales?limit=50${customerId ? `&customerId=${encodeURIComponent(customerId)}` : ''}`,
        { signal },
      ),
    [customerId],
  );

  const sales = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.sales}</h1>
        <Link
          href="/sales/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.newSale}
        </Link>
      </header>

      <Card className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error.message}
          </p>
        ) : null}

        {isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16" />
            ))}
          </div>
        ) : sales.length === 0 ? (
          <EmptyState title={dictionary.nav.sales} description={dictionary.sale.emptyCartHint} />
        ) : (
          <ul className="divide-y divide-border">
            {sales.map((sale) => (
              <li key={sale.id}>
                <Link
                  href={`/sales/${sale.id}`}
                  className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{sale.saleNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {sale.businessDate instanceof Date
                        ? sale.businessDate.toISOString().slice(0, 10)
                        : String(sale.businessDate).slice(0, 10)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <StatusChip
                      kind={
                        sale.status === 'cancelled'
                          ? 'cancelled'
                          : sale.status === 'partially_returned'
                            ? 'returned'
                            : sale.receivableMinor > 0
                              ? sale.paidMinor > 0
                                ? 'partial'
                                : 'credit'
                              : 'paid'
                      }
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
    </div>
  );
}
