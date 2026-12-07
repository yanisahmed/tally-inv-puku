'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { LowStockIndicator, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api } from '@/lib/api-client';
import { formatMoney, formatQuantity } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface ProductSummary {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  purchaseCostMinor: number;
  sellingPriceMinor: number;
  stockQuantity: number;
  lowStockThreshold: number;
  isArchived: boolean;
}

interface ProductsResponse {
  items: ProductSummary[];
  page: number;
  totalPages: number;
  total: number;
}

/** Product list with search and stock-status filtering. */
export default function ProductsPage() {
  const dictionary = useDictionary();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [pendingArchiveId, setPendingArchiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, error: loadError, isLoading, refetch } = useQuery<ProductsResponse>(
    (signal) => {
      const params = new URLSearchParams({ limit: '25', status });

      if (search) {
        params.set('search', search);
      }

      if (stockStatus) {
        params.set('stockStatus', stockStatus);
      }

      return api.get<ProductsResponse>(`/api/products?${params.toString()}`, { signal });
    },
    [search, stockStatus, status],
  );

  const products = data?.items ?? [];

  async function archiveProduct(productId: string) {
    setError(null);

    try {
      await api.delete(`/api/products/${productId}`);
      setPendingArchiveId(null);
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

  async function restoreProduct(productId: string) {
    setError(null);

    try {
      await api.patch(`/api/products/${productId}`, { isArchived: false });
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.products}</h1>
        <Link
          href="/products/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.addProduct}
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
            value={stockStatus}
            onChange={(event) => setStockStatus(event.target.value)}
            aria-label={dictionary.product.stock}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">{dictionary.product.stock}</option>
            <option value="available">{dictionary.status.available}</option>
            <option value="low">{dictionary.status.low}</option>
            <option value="out">{dictionary.status.out}</option>
          </select>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as 'active' | 'archived')}
            aria-label={dictionary.product.archived}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="active">{dictionary.status.active}</option>
            <option value="archived">{dictionary.product.archived}</option>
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
        ) : products.length === 0 ? (
          <EmptyState
            title={dictionary.product.empty}
            action={
              <Link href="/products/new">
                <Button size="sm">{dictionary.actions.addProduct}</Button>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {products.map((product) => {
              const isLow = product.stockQuantity <= product.lowStockThreshold * 1000;

              return (
                <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/products/${product.id}`}
                      className="text-sm font-medium underline-offset-4 hover:underline"
                    >
                      {product.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {product.sku ? `${product.sku} · ` : ''}
                      {formatMoney(product.sellingPriceMinor, 'en')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">
                      {formatQuantity(product.stockQuantity, 'en')} {product.unit}
                    </span>
                    {product.isArchived ? (
                      <StatusChip kind="cancelled" label={dictionary.product.archived} />
                    ) : isLow ? (
                      <LowStockIndicator
                        quantity={product.stockQuantity}
                        threshold={product.lowStockThreshold * 1000}
                        unit={product.unit}
                      />
                    ) : null}

                    <Link href={`/products/${product.id}`}>
                      <Button size="sm" variant="ghost">
                        {dictionary.actions.view}
                      </Button>
                    </Link>

                    {product.isArchived ? null : (
                      <Link href={`/products/${product.id}/edit`}>
                        <Button size="sm" variant="ghost">
                          {dictionary.actions.edit}
                        </Button>
                      </Link>
                    )}

                    {product.isArchived ? (
                      <Button size="sm" variant="ghost" onClick={() => restoreProduct(product.id)}>
                        {dictionary.actions.restore}
                      </Button>
                    ) : null}

                    {product.isArchived ? null : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setPendingArchiveId(product.id)}
                      >
                        {dictionary.actions.delete}
                      </Button>
                    )}
                  </div>

                  {pendingArchiveId === product.id ? (
                    <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2">
                      <p className="flex-1 text-sm font-medium text-destructive">
                        {dictionary.product.archiveTitle}
                      </p>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => archiveProduct(product.id)}
                      >
                        {dictionary.product.archiveConfirm}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPendingArchiveId(null)}>
                        {dictionary.actions.cancel}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
