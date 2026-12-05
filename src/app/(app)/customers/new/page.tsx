'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/** New-customer form. */
export default function NewCustomerPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  const [form, setForm] = useState({
    name: '',
    phone: '',
    address: '',
    notes: '',
    openingBalance: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      const customer = await api.post<{ id: string }>('/api/customers', {
        name: form.name,
        phone: form.phone,
        address: form.address || null,
        notes: form.notes || null,
        openingBalanceMinor: Math.round(Number.parseFloat(form.openingBalance || '0') * 100),
      });

      router.push(`/customers/${customer.id}`);
      router.refresh();
    } catch (caught: unknown) {
      if (caught instanceof ApiRequestError) {
        setFieldErrors(caught.fields);
        setFormError(caught.message);
      } else {
        setFormError(dictionary.common.saveFailed);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.actions.addCustomer}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-4">
        <Field label={dictionary.product.name} htmlFor="name" error={fieldErrors.name?.[0]} required>
          <Input
            id="name"
            value={form.name}
            onChange={(event) => update('name', event.target.value)}
            required
          />
        </Field>

        <Field label={dictionary.auth.phone} htmlFor="phone" error={fieldErrors.phone?.[0]} required>
          <Input
            id="phone"
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(event) => update('phone', event.target.value)}
            required
          />
        </Field>

        <Field
          label={dictionary.auth.address}
          htmlFor="address"
          error={fieldErrors.address?.[0]}
          hint={dictionary.common.optional}
        >
          <Input
            id="address"
            value={form.address}
            onChange={(event) => update('address', event.target.value)}
          />
        </Field>

        <Field
          label={dictionary.ledger.openingBalance}
          htmlFor="openingBalance"
          error={fieldErrors.openingBalanceMinor?.[0]}
          hint={dictionary.dashboard.receivableNote}
        >
          <Input
            id="openingBalance"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={form.openingBalance}
            onChange={(event) => update('openingBalance', event.target.value)}
          />
        </Field>

        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
        </Button>
      </Card>
    </form>
  );
}
