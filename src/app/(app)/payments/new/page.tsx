'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { TransactionTotals } from '@/components/shared/financial';
import { Button, Card, Field, Input } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { ApiRequestError, api, newIdempotencyKey } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import { useDictionary } from '@/locales/provider';

interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
}

interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  outstandingBalanceMinor: number;
}

interface CustomersResponse {
  items: CustomerSummary[];
}

interface SuppliersResponse {
  items: SupplierSummary[];
}

type CounterpartyType = 'customer' | 'supplier';

/**
 * Payment entry.
 *
 * The outstanding balance is shown before the amount is entered so a merchant
 * can confirm they are paying the right party.
 */
export default function NewPaymentPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  const [counterpartyType, setCounterpartyType] = useState<CounterpartyType>('customer');
  const [counterpartyId, setCounterpartyId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const customersQuery = useQuery<CustomersResponse>(
    (signal) => api.get<CustomersResponse>('/api/customers?limit=50&outstandingStatus=has_due', { signal }),
    [],
  );

  const suppliersQuery = useQuery<SuppliersResponse>(
    (signal) => api.get<SuppliersResponse>('/api/suppliers?limit=50&outstandingStatus=has_due', { signal }),
    [],
  );

  const outstandingMinor =
    counterpartyType === 'customer'
      ? (customersQuery.data?.items.find((item) => item.id === counterpartyId)?.outstandingBalanceMinor ?? 0)
      : (suppliersQuery.data?.items.find((item) => item.id === counterpartyId)?.outstandingBalanceMinor ?? 0);

  const amountMinor = Math.round(Number.parseFloat(amount || '0') * 100);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setIsSubmitting(true);

    try {
      await api.post(
        '/api/payments',
        {
          counterpartyType,
          customerId: counterpartyType === 'customer' ? counterpartyId : null,
          supplierId: counterpartyType === 'supplier' ? counterpartyId : null,
          amountMinor,
          method,
          notes: notes || null,
        },
        { idempotencyKey: newIdempotencyKey() },
      );

      router.push('/payments');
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

  const options = counterpartyType === 'customer' ? customersQuery.data?.items : suppliersQuery.data?.items;

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.payment.title}</h1>

      {formError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <Card className="flex flex-col gap-4">
        <div role="group" aria-label={dictionary.payment.customer} className="grid grid-cols-2 gap-2">
          {(['customer', 'supplier'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={counterpartyType === type}
              onClick={() => {
                setCounterpartyType(type);
                setCounterpartyId('');
              }}
              className={
                counterpartyType === type
                  ? 'h-11 rounded-lg bg-primary-soft text-sm font-medium text-primary-strong ring-1 ring-primary'
                  : 'h-11 rounded-lg border border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted'
              }
            >
              {dictionary.payment[type]}
            </button>
          ))}
        </div>

        <Field
          label={counterpartyType === 'customer' ? dictionary.payment.customer : dictionary.payment.supplier}
          htmlFor="counterparty"
          error={fieldErrors.customerId?.[0] ?? fieldErrors.supplierId?.[0]}
          required
        >
          <select
            id="counterparty"
            value={counterpartyId}
            onChange={(event) => setCounterpartyId(event.target.value)}
            className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"
          >
            <option value="">—</option>
            {options?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.phone} · {formatMoney(item.outstandingBalanceMinor, 'en')}
              </option>
            ))}
          </select>
        </Field>

        <div className="rounded-lg border border-border bg-surface-muted px-3 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {dictionary.payment.outstanding}
          </p>
          <p className="text-xl font-semibold tabular-nums">{formatMoney(outstandingMinor, 'en')}</p>
        </div>

        <Field label={dictionary.payment.amount} htmlFor="amount" error={fieldErrors.amountMinor?.[0]} required>
          <Input
            id="amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </Field>

        <Field label={dictionary.payment.method} htmlFor="method" required>
          <div id="method" role="group" aria-label={dictionary.payment.method} className="grid grid-cols-3 gap-2">
            {(['cash', 'bank', 'mfs'] as const).map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={method === code}
                onClick={() => setMethod(code)}
                className={
                  method === code
                    ? 'h-11 rounded-lg bg-primary-soft text-sm font-medium text-primary-strong ring-1 ring-primary'
                    : 'h-11 rounded-lg border border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-muted'
                }
              >
                {PAYMENT_METHOD_LABELS[code].en}
              </button>
            ))}
          </div>
        </Field>

        <Field label={dictionary.payment.notes} htmlFor="notes" hint={dictionary.common.optional}>
          <Input id="notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>

        <TransactionTotals
          subtotalMinor={amountMinor}
          totalMinor={amountMinor}
          paidMinor={amountMinor}
          dueMinor={Math.max(outstandingMinor - amountMinor, 0)}
        />

        <Button type="submit" size="lg" disabled={isSubmitting || !counterpartyId}>
          {isSubmitting ? dictionary.common.loading : dictionary.actions.save}
        </Button>
      </Card>
    </form>
  );
}
