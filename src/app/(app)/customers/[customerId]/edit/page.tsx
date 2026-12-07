'use client';

import { useRouter } from 'next/navigation';
import { use, useState } from 'react';

import { CustomerForm } from '@/components/shared/customer-form';
import { Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

interface CustomerResponse {
  id: string;
  name: string;
  phone: string;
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

  const { data, error, isLoading } = useQuery<CustomerResponse>(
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
      <div className="rounded-lg border border-success/25 bg-success-soft px-3 py-2">
        <p role="status" className="text-sm font-medium text-success">
          {dictionary.actions.save}
        </p>
      </div>
    );
  }

  return (
    <CustomerForm
      customer={{
        id: data.id,
        name: data.name,
        phone: data.phone,
        address: data.address,
        notes: data.notes,
        openingBalanceMinor: data.openingBalanceMinor,
      }}
      title={dictionary.customer.editTitle}
      hint={dictionary.customer.editHint}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={() => {
        setIsSaved(true);
        router.refresh();
      }}
    />
  );
}
