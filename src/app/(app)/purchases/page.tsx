'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import { StatusChip } from '@/components/shared/financial';
import { Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface PurchaseRecord {
  id: string;
  purchaseNumber: string;
  status: string;
  businessDate: Date;
  totalMinor: number;
  paidMinor: number;
  payableMinor: number;
  paymentMode: string;
}

interface PurchasesResponse {
  items: PurchaseRecord[];
}

/** Purchase history. */
export default function PurchasesPage() {
  const dictionary = useDictionary();
  const searchParams = useSearchParams();
  const supplierId = searchParams.get('supplierId') ?? '';

  const { data, error, isLoading } = useQuery<PurchasesResponse>(
    (signal) =>
      api.get<PurchasesResponse>(
        `/api/purchases?limit=50${supplierId ? `&supplierId=${encodeURIComponent(supplierId)}` : ''}`,
        { signal },
      ),
    [supplierId],
  );

  const purchases = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.purchases}</h1>
        <Link
          href="/purchases/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.newPurchase}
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
        ) : purchases.length === 0 ? (
          <EmptyState title={dictionary.nav.purchases} description={dictionary.actions.newPurchase} />
        ) : (
          <ul className="divide-y divide-border">
            {purchases.map((purchase) => (
              <li key={purchase.id}>
                <Link
                  href={`/purchases/${purchase.id}`}
                  className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{purchase.purchaseNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {purchase.businessDate instanceof Date
                        ? purchase.businessDate.toISOString().slice(0, 10)
                        : String(purchase.businessDate).slice(0, 10)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <StatusChip
                      kind={
                        purchase.status === 'cancelled'
                          ? 'cancelled'
                          : purchase.status === 'partially_returned'
                            ? 'returned'
                            : purchase.payableMinor > 0
                              ? purchase.paidMinor > 0
                                ? 'partial'
                                : 'credit'
                              : 'paid'
                      }
                    />
                    <span className="text-sm font-semibold tabular-nums">
                      {formatMoney(purchase.totalMinor, 'en')}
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
