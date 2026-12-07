'use client';

import { useState } from 'react';

import { ProductForm } from '@/components/shared/product-form';
import { Button, Card } from '@/components/ui';
import { useDictionary } from '@/locales/provider';

/** Product creation form. */
export default function NewProductPage() {
  const dictionary = useDictionary();
  const [isSaved, setIsSaved] = useState(false);

  if (isSaved) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <span aria-hidden="true" className="text-4xl text-success">
          ✓
        </span>
        <p className="text-sm font-medium">{dictionary.actions.addProduct}</p>
        <Button onClick={() => setIsSaved(false)}>{dictionary.actions.addProduct}</Button>
      </Card>
    );
  }

  return (
    <ProductForm
      title={dictionary.actions.addProduct}
      submitLabel={dictionary.actions.save}
      onSaved={() => setIsSaved(true)}
    />
  );
}
