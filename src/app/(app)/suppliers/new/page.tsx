'use client';

import { useRouter } from 'next/navigation';

import { SupplierForm } from '@/components/shared/supplier-form';
import { useDictionary } from '@/locales/provider';

/** New-supplier form. */
export default function NewSupplierPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  return (
    <SupplierForm
      title={dictionary.actions.addSupplier}
      submitLabel={dictionary.actions.save}
      onCancel={() => router.back()}
      onSaved={(supplierId) => {
        router.push(`/suppliers/${supplierId}`);
        router.refresh();
      }}
    />
  );
}
