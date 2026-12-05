'use client';

import { useState, type FormEvent } from 'react';

import { Button, Card, Field, Input } from '@/components/ui';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import { useDictionary } from '@/locales/provider';

const EXPENSE_CATEGORIES = [
  { code: 'rent', label: 'Rent' },
  { code: 'transport', label: 'Transport' },
  { code: 'utilities', label: 'Utilities' },
  { code: 'salary', label: 'Salary' },
  { code: 'maintenance', label: 'Maintenance' },
  { code: 'other', label: 'Other' },
];

/** New-expense form. Expenses never touch stock or a party balance. */
export default function NewExpensePage() {
  const dictionary = useDictionary();

  const [form, setForm] = useState({
    category: 'transport',
    amount: '',
    method: 'cash',
    description: '',
    reference: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  const amountMinor = Math.round(Number.parseFloat(form.amount || '0') * 100);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post(
        '/api/expenses',
        {
          category: form.category,
          amountMinor,
          method: form.method,
          description: form.description,
          reference: form.reference || null,
        },
        { idempotencyKey: newIdempotencyKey() },
      );

      setIsSaved(true);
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

  if (isSaved) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <span aria-hidden="true" className="text-4xl text-success">
          ✓
        </span>
        <p className="text-sm font-medium">{formatMoney(amountMinor, 'en')}</p>
        <Button onClick={() => setIsSaved(false)}>{dictionary.actions.newExpense}</Button>
      </Card>
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.expense.title}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-4">
        <Field label={dictionary.expense.amount} htmlFor="amount" error={fieldErrors.amountMinor?.[0]} required>
          <Input
            id="amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={form.amount}
            onChange={(event) => update('amount', event.target.value)}
            required
          />
        </Field>

        <Field label={dictionary.expense.category} htmlFor="category" required>
          <select
            id="category"
            value={form.category}
            onChange={(event) => update('category', event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            {EXPENSE_CATEGORIES.map((category) => (
              <option key={category.code} value={category.code}>
                {category.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label={dictionary.expense.method} htmlFor="method" required>
          <div id="method" role="group" aria-label={dictionary.expense.method} className="grid grid-cols-3 gap-2">
            {(['cash', 'bank', 'mfs'] as const).map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={form.method === code}
                onClick={() => update('method', code)}
                className={
                  form.method === code
                    ? 'h-11 rounded-lg bg-primary-soft text-sm font-medium text-primary-strong ring-1 ring-primary'
                    : 'h-11 rounded-lg border border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted'
                }
              >
                {PAYMENT_METHOD_LABELS[code].en}
              </button>
            ))}
          </div>
        </Field>

        <Field
          label={dictionary.expense.description}
          htmlFor="description"
          error={fieldErrors.description?.[0]}
          required
        >
          <Input
            id="description"
            value={form.description}
            onChange={(event) => update('description', event.target.value)}
            required
          />
        </Field>

        <Field
          label={dictionary.payment.reference}
          htmlFor="reference"
          error={fieldErrors.reference?.[0]}
          hint={dictionary.common.optional}
        >
          <Input
            id="reference"
            value={form.reference}
            onChange={(event) => update('reference', event.target.value)}
          />
        </Field>

        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
        </Button>
      </Card>
    </form>
  );
}
