'use client';

import { useRouter } from 'next/navigation';

import { CustomerForm } from '@/components/shared/customer-form';
import { useDictionary } from '@/locales/provider';

/** New-customer form. */
export default function NewCustomerPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  return (
    <CustomerForm
      title={dictionary.actions.addCustomer}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={(customerId) => {
        router.push(`/customers/${customerId}`);
        router.refresh();
      }}
    />
  );
}
