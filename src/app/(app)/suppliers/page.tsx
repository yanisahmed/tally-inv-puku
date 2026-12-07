'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
  totalPurchasedMinor: number;
  totalPaidMinor: number;
  isArchived: boolean;
}

interface SuppliersResponse {
  items: SupplierSummary[];
}

/** Supplier list with the outstanding payable as the primary figure. */
export default function SuppliersPage() {
  const dictionary = useDictionary();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [pendingArchiveId, setPendingArchiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, error: loadError, isLoading, refetch } = useQuery<SuppliersResponse>(
    (signal) => {
      const params = new URLSearchParams({ limit: '50', status });

      if (search) {
        params.set('search', search);
      }

      return api.get<SuppliersResponse>(`/api/suppliers?${params.toString()}`, { signal });
    },
    [search, status],
  );

  const suppliers = data?.items ?? [];

  async function archiveSupplier(supplierId: string) {
    setError(null);

    try {
      await api.delete(`/api/suppliers/${supplierId}`);
      setPendingArchiveId(null);
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

  async function restoreSupplier(supplierId: string) {
    setError(null);

    try {
      await api.patch(`/api/suppliers/${supplierId}`, { isArchived: false });
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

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
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={dictionary.actions.search}
            aria-label={dictionary.actions.search}
          />
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as 'active' | 'archived')}
            aria-label={dictionary.supplier.archived}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="active">{dictionary.status.active}</option>
            <option value="archived">{dictionary.supplier.archived}</option>
          </select>
        </div>

        {loadError ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {loadError.message}
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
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
            description={dictionary.supplier.empty}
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
              <li
                key={supplier.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/suppliers/${supplier.id}`}
                    className="text-sm font-medium underline-offset-4 hover:underline"
                  >
                    {supplier.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{supplier.phone}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {supplier.isArchived ? (
                    <StatusChip kind="cancelled" label={dictionary.supplier.archived} />
                  ) : (
                    <span className="text-sm font-semibold tabular-nums text-info">
                      {formatMoney(supplier.outstandingBalanceMinor, 'en')}
                    </span>
                  )}

                  <Link href={`/suppliers/${supplier.id}`}>
                    <Button size="sm" variant="ghost">
                      {dictionary.actions.view}
                    </Button>
                  </Link>

                  {supplier.isArchived ? null : (
                    <Link href={`/suppliers/${supplier.id}/edit`}>
                      <Button size="sm" variant="ghost">
                        {dictionary.actions.edit}
                      </Button>
                    </Link>
                  )}

                  {supplier.isArchived ? (
                    <Button size="sm" variant="ghost" onClick={() => restoreSupplier(supplier.id)}>
                      {dictionary.actions.restore}
                    </Button>
                  ) : null}

                  {supplier.isArchived ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPendingArchiveId(supplier.id)}
                    >
                      {dictionary.actions.delete}
                    </Button>
                  )}
                </div>

                {pendingArchiveId === supplier.id ? (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2">
                    <p className="flex-1 text-sm font-medium text-destructive">
                      {dictionary.supplier.archiveTitle}
                    </p>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => archiveSupplier(supplier.id)}
                    >
                      {dictionary.supplier.archiveConfirm}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPendingArchiveId(null)}>
                      {dictionary.actions.cancel}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
