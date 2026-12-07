'use client';

import { useRouter } from 'next/navigation';
import { use, useState } from 'react';

import { ProductForm } from '@/components/shared/product-form';
import { Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface ProductResponse {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  purchaseCostMinor: number;
  sellingPriceMinor: number;
  lowStockThreshold: number;
}

/** Product edit form. */
export default function EditProductPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);

  const { data, error, isLoading } = useQuery<ProductResponse>(
    (signal) => api.get<ProductResponse>(`/api/products/${productId}`, { signal }),
    [productId],
  );

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-96" />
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
    <ProductForm
      product={{
        id: data.id,
        name: data.name,
        sku: data.sku,
        barcode: data.barcode,
        unit: data.unit,
        purchaseCostMinor: data.purchaseCostMinor,
        sellingPriceMinor: data.sellingPriceMinor,
        lowStockThreshold: data.lowStockThreshold,
      }}
      title={dictionary.product.editTitle}
      hint={dictionary.product.editHint}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={() => {
        setIsSaved(true);
        router.refresh();
      }}
    />
  );
}
