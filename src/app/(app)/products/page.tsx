'use client';

import Link from 'next/link';
import { useState } from 'react';

import { LowStockIndicator, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney, formatQuantity } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface ProductSummary {
  id: string;
  name: string;
  sku: string;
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
  const [search, setSearch] = useState('');
  const [stockStatus, setStockStatus] = useState('');

  const { data, error, isLoading } = useQuery<ProductsResponse>(
    (signal) => {
      const params = new URLSearchParams({ limit: '25' });

      if (search) {
        params.set('search', search);
      }

      if (stockStatus) {
        params.set('stockStatus', stockStatus);
      }

      return api.get<ProductsResponse>(`/api/products?${params.toString()}`, { signal });
    },
    [search, stockStatus],
  );

  const products = data?.items ?? [];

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
        </div>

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
                      {product.sku} · {formatMoney(product.sellingPriceMinor, 'en')}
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

                    {product.isArchived ? null : (
                      <Link href={`/products/${product.id}/edit`}>
                        <Button size="sm" variant="ghost">
                          {dictionary.actions.edit}
                        </Button>
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
