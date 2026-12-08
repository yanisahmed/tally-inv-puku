'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { use, useState } from 'react';

import { SupplierForm } from '@/components/shared/supplier-form';
import { Button, Card, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface SupplierResponse {
  id: string;
  name: string;
  phone: string;
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  isArchived: boolean;
}

/** Supplier edit form. */
export default function EditSupplierPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);
  // The form holds its own state, so it is remounted with a new key to pick up
  // the values that were saved.
  const [formKey, setFormKey] = useState(0);

  const { data, error, isLoading, refetch } = useQuery<SupplierResponse>(
    (signal) => api.get<SupplierResponse>(`/api/suppliers/${supplierId}`, { signal }),
    [supplierId],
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
          <Link href="/suppliers">
            <Button variant="ghost">{dictionary.nav.suppliers}</Button>
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <SupplierForm
      key={formKey}
      supplier={{
        id: data.id,
        name: data.name,
        phone: data.phone,
        locale: data.locale ?? null,
        address: data.address,
        notes: data.notes,
        openingBalanceMinor: data.openingBalanceMinor,
      }}
      title={dictionary.supplier.editTitle}
      hint={dictionary.supplier.editHint}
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
