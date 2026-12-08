'use client';

import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Customer form.
 *
 * The same fields are used to add a customer and to edit one, so the two
 * screens cannot drift apart. The opening balance only exists when the
 * customer is created: it is a ledger posting, so it can never be edited.
 */

export interface CustomerFormValues {
  name: string;
  phone: string;
  /** The language this customer reads, used for their messages. */
  locale: '' | 'en' | 'bn';
  address: string;
  notes: string;
  openingBalance: string;
}

export interface CustomerFormProps {
  /** The customer being edited, or null when a new customer is being added. */
  customer?: {
    id: string;
    name: string;
    phone: string;
    /** The language this customer reads, used for their messages. */
    locale: 'en' | 'bn' | null;
    address: string | null;
    notes: string | null;
    openingBalanceMinor: number;
  } | null;
  /** Called after the customer is saved. */
  onSaved?: (customerId: string) => void | Promise<void>;
  /** Called when the form is cancelled. */
  onCancel?: () => void;
  /** Heading shown above the form. */
  title: string;
  /** Extra hint shown under the heading. */
  hint?: string;
  /** Submit button label. */
  submitLabel: string;
}

const EMPTY_VALUES: CustomerFormValues = {
  name: '',
  phone: '',
  locale: '',
  address: '',
  notes: '',
  openingBalance: '',
};

export function CustomerForm({
  customer = null,
  onSaved,
  onCancel,
  title,
  hint,
  submitLabel,
}: CustomerFormProps) {
  const dictionary = useDictionary();
  const isEditing = Boolean(customer);

  const [form, setForm] = useState<CustomerFormValues>(() =>
    customer
      ? {
          name: customer.name,
          phone: customer.phone,
          locale: customer.locale ?? '',
          address: customer.address ?? '',
          notes: customer.notes ?? '',
          openingBalance: '',
        }
      : EMPTY_VALUES,
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function update(field: keyof CustomerFormValues, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      if (customer) {
        const updated = await api.patch<{ id: string }>(`/api/customers/${customer.id}`, {
          name: form.name,
          phone: form.phone,
          locale: form.locale || null,
          address: form.address || null,
          notes: form.notes || null,
        });

        await onSaved?.(updated?.id ?? customer.id);
      } else {
        const created = await api.post<{ id: string }>('/api/customers', {
          name: form.name,
          phone: form.phone,
          locale: form.locale || null,
          address: form.address || null,
          notes: form.notes || null,
          // The client parses the decimal amount into integer poisha.
          openingBalanceMinor: Math.round(Number.parseFloat(form.openingBalance || '0') * 100),
        });

        await onSaved?.(created?.id ?? '');
      }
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
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      </div>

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
          label={dictionary.whatsapp.contactLanguage}
          htmlFor="locale"
          error={fieldErrors.locale?.[0]}
          hint={dictionary.whatsapp.contactLanguageHint}
        >
          <select
            id="locale"
            value={form.locale}
            onChange={(event) => update('locale', event.target.value as CustomerFormValues['locale'])}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">{dictionary.whatsapp.useBusinessDefault}</option>
            <option value="en">English</option>
            <option value="bn">বাংলা</option>
          </select>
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
          label={dictionary.customer.notes}
          htmlFor="notes"
          error={fieldErrors.notes?.[0]}
          hint={dictionary.common.optional}
        >
          <Input
            id="notes"
            value={form.notes}
            onChange={(event) => update('notes', event.target.value)}
          />
        </Field>

        {isEditing ? null : (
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
        )}

        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? dictionary.common.loading : submitLabel}
          </Button>

          {onCancel ? (
            <Button type="button" variant="outline" size="lg" onClick={onCancel}>
              {dictionary.actions.cancel}
            </Button>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
