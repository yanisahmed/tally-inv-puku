'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
  totalPurchasedMinor: number;
  totalPaidMinor: number;
}

interface SuppliersResponse {
  items: SupplierSummary[];
}

/** Supplier list with the outstanding payable as the primary figure. */
export default function SuppliersPage() {
  const dictionary = useDictionary();
  const [search, setSearch] = useState('');

  const { data, error, isLoading } = useQuery<SuppliersResponse>(
    (signal) =>
      api.get<SuppliersResponse>(`/api/suppliers?limit=50&search=${encodeURIComponent(search)}`, {
        signal,
      }),
    [search],
  );

  const suppliers = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.suppliers}</h1>
        <Link
          href="/suppliers/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.addSupplier}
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
        ) : suppliers.length === 0 ? (
          <EmptyState
            title={dictionary.nav.suppliers}
            description={dictionary.actions.addSupplier}
            action={
              <Link href="/suppliers/new">
                <span className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
                  {dictionary.actions.addSupplier}
                </span>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {suppliers.map((supplier) => (
              <li key={supplier.id}>
                <Link
                  href={`/suppliers/${supplier.id}`}
                  className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{supplier.name}</p>
                    <p className="text-xs text-muted-foreground">{supplier.phone}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-info">
                      {formatMoney(supplier.outstandingBalanceMinor, 'en')}
                    </p>
                    <p className="text-xs text-muted-foreground">{dictionary.purchase.payable}</p>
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
