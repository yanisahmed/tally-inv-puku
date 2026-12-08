'use client';

import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * Supplier form.
 *
 * The same fields are used to add a supplier and to edit one, so the two
 * screens cannot drift apart. The opening balance only exists when the
 * supplier is created: it is a ledger posting, so it can never be edited.
 */

export interface SupplierFormValues {
  name: string;
  phone: string;
  /** The language this supplier reads, used for their messages. */
  locale: '' | 'en' | 'bn';
  address: string;
  notes: string;
  openingBalance: string;
}

export interface SupplierFormProps {
  /** The supplier being edited, or null when a new supplier is being added. */
  supplier?: {
    id: string;
    name: string;
    phone: string;
    /** The language this supplier reads, used for their messages. */
    locale: 'en' | 'bn' | null;
    address: string | null;
    notes: string | null;
    openingBalanceMinor: number;
  } | null;
  /** Called after the supplier is saved. */
  onSaved?: (supplierId: string) => void | Promise<void>;
  /** Called when the form is cancelled. */
  onCancel?: () => void;
  /** Heading shown above the form. */
  title: string;
  /** Extra hint shown under the heading. */
  hint?: string;
  /** Submit button label. */
  submitLabel: string;
}

const EMPTY_VALUES: SupplierFormValues = {
  name: '',
  phone: '',
  locale: '',
  address: '',
  notes: '',
  openingBalance: '',
};

export function SupplierForm({
  supplier = null,
  onSaved,
  onCancel,
  title,
  hint,
  submitLabel,
}: SupplierFormProps) {
  const dictionary = useDictionary();
  const isEditing = Boolean(supplier);

  const [form, setForm] = useState<SupplierFormValues>(() =>
    supplier
      ? {
          name: supplier.name,
          phone: supplier.phone,
          locale: supplier.locale ?? '',
          address: supplier.address ?? '',
          notes: supplier.notes ?? '',
          openingBalance: '',
        }
      : EMPTY_VALUES,
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function update(field: keyof SupplierFormValues, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      if (supplier) {
        const updated = await api.patch<{ id: string }>(`/api/suppliers/${supplier.id}`, {
          name: form.name,
          phone: form.phone,
          locale: form.locale || null,
          address: form.address || null,
          notes: form.notes || null,
        });

        await onSaved?.(updated?.id ?? supplier.id);
      } else {
        const created = await api.post<{ id: string }>('/api/suppliers', {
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
            onChange={(event) => update('locale', event.target.value as SupplierFormValues['locale'])}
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
          label={dictionary.supplier.notes}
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
            hint={dictionary.dashboard.payableNote}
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
