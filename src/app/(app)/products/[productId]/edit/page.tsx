'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { use, useState } from 'react';

import { ProductForm } from '@/components/shared/product-form';
import { Button, Card, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Product detail response.
 *
 * The endpoint wraps the record with its stock movements, so the product
 * itself sits under `product`.
 */
interface ProductDetailResponse {
  product: {
    _id: unknown;
    name: string;
    sku: string | null;
    barcode: string | null;
    categoryId: { _id: unknown; name: string } | null;
    unit: string;
    purchaseCostMinor: number;
    sellingPriceMinor: number;
    lowStockThreshold: number;
  };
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
  // The form holds its own state, so it is remounted with a new key to pick up
  // the values that were saved.
  const [formKey, setFormKey] = useState(0);

  const { data, error, isLoading, refetch } = useQuery<ProductDetailResponse>(
    (signal) => api.get<ProductDetailResponse>(`/api/products/${productId}`, { signal }),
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
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <span aria-hidden="true" className="text-4xl text-success">
          ✓
        </span>
        <p role="status" className="text-sm font-medium text-success">
          {dictionary.actions.save}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            onClick={() => {
              setFormKey((current) => current + 1);
              setIsSaved(false);
            }}
          >
            {dictionary.actions.edit}
          </Button>
          <Link href="/products">
            <Button variant="ghost">{dictionary.nav.products}</Button>
          </Link>
        </div>
      </Card>
    );
  }

  const product = data.product;

  return (
    <ProductForm
      key={formKey}
      product={{
        id: String(product._id),
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        categoryId: product.categoryId ? String(product.categoryId._id) : null,
        unit: product.unit,
        purchaseCostMinor: product.purchaseCostMinor,
        sellingPriceMinor: product.sellingPriceMinor,
        lowStockThreshold: product.lowStockThreshold,
      }}
      title={dictionary.product.editTitle}
      hint={dictionary.product.editHint}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={async () => {
        // The fresh record is loaded before the success state appears, so that
        // continuing to edit shows the values that were just saved.
        await refetch();
        setFormKey((current) => current + 1);
        setIsSaved(true);
        router.refresh();
      }}
    />
  );
}
