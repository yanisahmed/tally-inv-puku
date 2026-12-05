'use client';

import Link from 'next/link';

import { StatusChip } from '@/components/shared/financial';
import { Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface PaymentRecord {
  id: string;
  paymentNumber: string;
  direction: 'inbound' | 'outbound';
  counterpartyType: 'customer' | 'supplier';
  amountMinor: number;
  method: string;
  businessDate: Date;
  status: string;
}

interface PaymentsResponse {
  items: PaymentRecord[];
}

/** Payment history. */
export default function PaymentsPage() {
  const dictionary = useDictionary();

  const { data, error, isLoading } = useQuery<PaymentsResponse>(
    (signal) => api.get<PaymentsResponse>('/api/payments?limit=50', { signal }),
    [],
  );

  const payments = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.payments}</h1>
        <Link
          href="/payments/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.recordPayment}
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
        ) : payments.length === 0 ? (
          <EmptyState title={dictionary.nav.payments} description={dictionary.actions.recordPayment} />
        ) : (
          <ul className="divide-y divide-border">
            {payments.map((payment) => (
              <li key={payment.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{payment.paymentNumber}</p>
                  <p className="text-xs text-muted-foreground">
                    {payment.businessDate instanceof Date
                      ? payment.businessDate.toISOString().slice(0, 10)
                      : String(payment.businessDate).slice(0, 10)}{' '}
                    · {payment.method}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <StatusChip
                    kind={payment.status === 'reversed' ? 'cancelled' : 'paid'}
                    label={payment.direction === 'inbound' ? dictionary.payment.received : dictionary.payment.made}
                  />
                  <span
                    className={
                      payment.direction === 'inbound'
                        ? 'text-sm font-semibold tabular-nums text-success'
                        : 'text-sm font-semibold tabular-nums text-destructive'
                    }
                  >
                    {formatMoney(payment.amountMinor, 'en')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
