'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
  totalBilledMinor: number;
  totalPaidMinor: number;
}

interface CustomersResponse {
  items: CustomerSummary[];
}

/** Customer list with the outstanding balance as the primary figure. */
export default function CustomersPage() {
  const dictionary = useDictionary();
  const [search, setSearch] = useState('');

  const { data, error, isLoading } = useQuery<CustomersResponse>(
    (signal) =>
      api.get<CustomersResponse>(`/api/customers?limit=50&search=${encodeURIComponent(search)}`, {
        signal,
      }),
    [search],
  );

  const customers = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.customers}</h1>
        <Link
          href="/customers/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.addCustomer}
        </Link>
      </header>

      <Card className="flex flex-col gap-3">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={dictionary.actions.search}
          aria-label={dictionary.actions.search}
        />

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
        ) : customers.length === 0 ? (
          <EmptyState
            title={dictionary.nav.customers}
            description={dictionary.actions.addCustomer}
            action={
              <Link href="/customers/new">
                <span className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
                  {dictionary.actions.addCustomer}
                </span>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {customers.map((customer) => (
              <li key={customer.id}>
                <Link
                  href={`/customers/${customer.id}`}
                  className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{customer.name}</p>
                    <p className="text-xs text-muted-foreground">{customer.phone}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-warning">
                      {formatMoney(customer.outstandingBalanceMinor, 'en')}
                    </p>
                    <p className="text-xs text-muted-foreground">{dictionary.ledger.outstanding}</p>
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
