'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { use, useState } from 'react';

import { CustomerForm } from '@/components/shared/customer-form';
import { Button, Card, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface CustomerResponse {
  id: string;
  name: string;
  phone: string;
  locale: 'en' | 'bn' | null;
  address: string | null;
  notes: string | null;
  openingBalanceMinor: number;
  isArchived: boolean;
}

/** Customer edit form. */
export default function EditCustomerPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = use(params);
  const dictionary = useDictionary();
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);
  // The form holds its own state, so it is remounted with a new key to pick up
  // the values that were saved.
  const [formKey, setFormKey] = useState(0);

  const { data, error, isLoading, refetch } = useQuery<CustomerResponse>(
    (signal) => api.get<CustomerResponse>(`/api/customers/${customerId}`, { signal }),
    [customerId],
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
          <Link href="/customers">
            <Button variant="ghost">{dictionary.nav.customers}</Button>
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <CustomerForm
      key={formKey}
      customer={{
        id: data.id,
        name: data.name,
        phone: data.phone,
        locale: data.locale ?? null,
        address: data.address,
        notes: data.notes,
        openingBalanceMinor: data.openingBalanceMinor,
      }}
      title={dictionary.customer.editTitle}
      hint={dictionary.customer.editHint}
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
