'use client';

import Link from 'next/link';

import { Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface ExpenseRecord {
  id: string;
  expenseNumber: string;
  category: { code: string; label: string } | null;
  amountMinor: number;
  method: string;
  description: string;
  businessDate: Date;
  status: string;
}

interface ExpensesResponse {
  items: ExpenseRecord[];
}

/** Expense history. */
export default function ExpensesPage() {
  const dictionary = useDictionary();

  const { data, error, isLoading } = useQuery<ExpensesResponse>(
    (signal) => api.get<ExpensesResponse>('/api/expenses?limit=50', { signal }),
    [],
  );

  const expenses = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.expenses}</h1>
        <Link
          href="/expenses/new"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
        >
          {dictionary.actions.newExpense}
        </Link>
      </header>

      <Card className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error.message}
          </p>
        ) : null}

        {isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16" />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState title={dictionary.expense.empty} description={dictionary.actions.newExpense} />
        ) : (
          <ul className="divide-y divide-border">
            {expenses.map((expense) => (
              <li key={expense.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{expense.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {expense.category?.label ?? 'Other'} · {expense.method} ·{' '}
                    {expense.businessDate instanceof Date
                      ? expense.businessDate.toISOString().slice(0, 10)
                      : String(expense.businessDate).slice(0, 10)}
                  </p>
                </div>

                <span className="shrink-0 text-sm font-semibold tabular-nums text-destructive">
                  {formatMoney(expense.amountMinor, 'en')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
