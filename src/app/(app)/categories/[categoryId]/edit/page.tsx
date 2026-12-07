'use client';

import { useRouter } from 'next/navigation';
import { use, useState } from 'react';

import { CategoryForm } from '@/components/shared/category-form';
import { Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface CategoryResponse {
  id: string;
  name: string;
  status: 'active' | 'archived';
}

/** Category edit form. */
export default function EditCategoryPage({
  params,
}: {
  params: Promise<{ categoryId: string }>;
}) {
  const { categoryId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);

  const { data, error, isLoading } = useQuery<CategoryResponse>(
    (signal) => api.get<CategoryResponse>(`/api/categories/${categoryId}`, { signal }),
    [categoryId],
  );

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2">
        <p role="alert" className="text-sm font-medium text-destructive">
          {error.message}
        </p>
      </div>
    );
  }

  if (isSaved) {
    return (
      <div className="rounded-lg border border-success/25 bg-success-soft px-3 py-2">
        <p role="status" className="text-sm font-medium text-success">
          {dictionary.actions.save}
        </p>
      </div>
    );
  }

  return (
    <CategoryForm
      category={{ id: data.id, name: data.name }}
      title={dictionary.category.editTitle}
      hint={dictionary.category.editHint}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={() => {
        setIsSaved(true);
        router.refresh();
      }}
    />
  );
}
