'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Input, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface CategorySummary {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'archived';
  productCount: number;
}

interface CategoriesResponse {
  items: CategorySummary[];
}

/** Category list with add, edit, archive and restore. */
export default function CategoriesPage() {
  const dictionary = useDictionary();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [pendingArchiveId, setPendingArchiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, error: loadError, isLoading, refetch } = useQuery<CategoriesResponse>(
    (signal) => {
      const params = new URLSearchParams({ status });

      if (search) {
        params.set('search', search);
      }

      return api.get<CategoriesResponse>(`/api/categories?${params.toString()}`, { signal });
    },
    [search, status],
  );

  const categories = data?.items ?? [];

  async function archiveCategory(categoryId: string) {
    setError(null);

    try {
      await api.delete(`/api/categories/${categoryId}`);
      setPendingArchiveId(null);
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

  async function restoreCategory(categoryId: string) {
    setError(null);

    try {
      await api.patch(`/api/categories/${categoryId}`, { status: 'active' });
      await refetch();
      router.refresh();
    } catch (caught: unknown) {
      setError(caught instanceof ApiRequestError ? caught.message : dictionary.common.saveFailed);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.category.title}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{dictionary.category.hint}</p>
        </div>

        <Link
          href="/categories/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.addCategory}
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
            aria-label={dictionary.category.archived}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="active">{dictionary.status.active}</option>
            <option value="archived">{dictionary.category.archived}</option>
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
        ) : categories.length === 0 ? (
          <EmptyState
            title={dictionary.category.title}
            description={dictionary.category.empty}
            action={
              <Link href="/categories/new">
                <span className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
                  {dictionary.actions.addCategory}
                </span>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {categories.map((category) => (
              <li key={category.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{category.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {dictionary.category.productCount}: {category.productCount}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {category.status === 'archived' ? (
                    <StatusChip kind="cancelled" label={dictionary.category.archived} />
                  ) : null}

                  <Link href={`/categories/${category.id}/edit`}>
                    <Button size="sm" variant="ghost">
                      {dictionary.actions.edit}
                    </Button>
                  </Link>

                  {category.status === 'archived' ? (
                    <Button size="sm" variant="ghost" onClick={() => restoreCategory(category.id)}>
                      {dictionary.actions.restore}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPendingArchiveId(category.id)}
                    >
                      {dictionary.actions.delete}
                    </Button>
                  )}
                </div>

                {pendingArchiveId === category.id ? (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2">
                    <p className="flex-1 text-sm font-medium text-destructive">
                      {dictionary.category.archiveTitle}
                    </p>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => archiveCategory(category.id)}
                    >
                      {dictionary.category.archiveConfirm}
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
