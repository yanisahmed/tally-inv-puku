'use client';

import { useRouter } from 'next/navigation';

import { CategoryForm } from '@/components/shared/category-form';
import { useDictionary } from '@/locales/provider';

/** New-category form. */
export default function NewCategoryPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  return (
    <CategoryForm
      title={dictionary.category.newTitle}
      hint={dictionary.category.newHint}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={() => {
        router.push('/categories');
        router.refresh();
      }}
    />
  );
}
