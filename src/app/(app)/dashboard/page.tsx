'use client';

import Link from 'next/link';

import { MetricCard, StatusChip } from '@/components/shared/financial';
import { Button, Card, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface DashboardResponse {
  date: string;
  sales: { grossMinor: number; returnsMinor: number; netMinor: number };
  purchases: { grossMinor: number; returnsMinor: number; netMinor: number };
  expenses: { totalMinor: number };
  cashFlow: { receivedMinor: number; paidMinor: number };
  balances: { customerReceivableMinor: number; supplierPayableMinor: number };
  inventory: { quantity: number; valueMinor: number; lowStockCount: number; productCount: number };
  profit: { grossProfitMinor: number; operatingProfitMinor: number };
  recentTransactions: Array<{
    id: string;
    type: 'sale' | 'purchase' | 'payment' | 'expense';
    reference: string;
    businessDate: string;
    totalMinor: number;
    direction: 'in' | 'out' | 'neutral';
    status: string;
    partyName: string | null;
  }>;
}

/**
 * Dashboard.
 *
 * Revenue, cash movement, outstanding balances, inventory and profit are shown
 * as separate groups so a collection is never read as revenue.
 */
export default function DashboardPage() {
  const dictionary = useDictionary();

  const { data, error, isLoading } = useQuery<DashboardResponse>(
    (signal) => api.get<DashboardResponse>('/api/dashboard', { signal }),
    [],
  );

  if (error) {
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm font-medium text-destructive">
          {error.message}
        </p>
      </Card>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-48" />
      </div>
    );
  }

  const profitPositive = data.profit.operatingProfitMinor >= 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{dictionary.dashboard.greeting}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.dashboard.title}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{data.date}</p>
        </div>

        <div className="flex gap-2">
          <Link
            href="/sales/new"
            className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong"
          >
            {dictionary.actions.newSale}
          </Link>
          <Link
            href="/payments/new"
            className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted"
          >
            {dictionary.actions.recordPayment}
          </Link>
        </div>
      </header>

      <section aria-label={dictionary.dashboard.title}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            label={dictionary.dashboard.todayNetSales}
            valueMinor={data.sales.netMinor}
            tone="success"
            hint={dictionary.dashboard.revenueNote}
          />
          <MetricCard
            label={dictionary.dashboard.todayExpenses}
            valueMinor={data.expenses.totalMinor}
            tone="danger"
            hint={dictionary.dashboard.cashNote}
          />
          <MetricCard
            label={dictionary.dashboard.customerReceivables}
            valueMinor={data.balances.customerReceivableMinor}
            tone="warning"
            hint={dictionary.dashboard.receivableNote}
          />
          <MetricCard
            label={dictionary.dashboard.supplierPayables}
            valueMinor={data.balances.supplierPayableMinor}
            tone="info"
            hint={dictionary.dashboard.payableNote}
          />
        </div>
      </section>

      <section aria-label={dictionary.dashboard.recentTransactions}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            label={dictionary.dashboard.todayPurchases}
            valueMinor={data.purchases.netMinor}
            hint={dictionary.dashboard.cashNote}
          />
          <MetricCard
            label={dictionary.dashboard.paymentsReceived}
            valueMinor={data.cashFlow.receivedMinor}
            tone="success"
            hint={dictionary.dashboard.cashNote}
          />
          <MetricCard
            label={dictionary.dashboard.paymentsMade}
            valueMinor={data.cashFlow.paidMinor}
            tone="danger"
            hint={dictionary.dashboard.cashNote}
          />
          <MetricCard
            label={dictionary.dashboard.estimatedGrossProfit}
            valueMinor={data.profit.operatingProfitMinor}
            tone={profitPositive ? 'success' : 'danger'}
            hint={dictionary.dashboard.profitNote}
          />
        </div>
      </section>

      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight">
            {dictionary.dashboard.inventoryValue}
          </h2>
          <Link
            href="/reports/current-stock"
            className="text-sm font-medium text-primary-strong underline-offset-4 hover:underline"
          >
            {dictionary.nav.reports}
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {dictionary.dashboard.inventoryValue}
            </p>
            <p className="text-xl font-semibold tabular-nums">
              {formatMoney(data.inventory.valueMinor, 'en')}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {dictionary.product.stock}
            </p>
            <p className="text-xl font-semibold tabular-nums">
              {(data.inventory.quantity / 1000).toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {dictionary.dashboard.lowStockProducts}
            </p>
            <p className="text-xl font-semibold tabular-nums">{data.inventory.lowStockCount}</p>
          </div>
        </div>
      </Card>

      <section aria-label={dictionary.dashboard.recentTransactions}>
        <h2 className="mb-3 text-base font-semibold tracking-tight">
          {dictionary.dashboard.recentTransactions}
        </h2>

        {data.recentTransactions.length === 0 ? (
          <EmptyState
            title={dictionary.dashboard.recentTransactions}
            description={dictionary.sale.emptyCartHint}
            action={
              <Link
                href="/sales/new"
                className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                {dictionary.actions.newSale}
              </Link>
            }
          />
        ) : (
          <Card className="overflow-hidden p-0">
            <ul className="divide-y divide-border">
              {data.recentTransactions.map((transaction) => (
                <li
                  key={transaction.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{transaction.reference}</p>
                    <p className="text-xs text-muted-foreground">
                      {transaction.businessDate}
                      {transaction.partyName ? ` · ${transaction.partyName}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <StatusChip
                      kind={
                        transaction.status === 'cancelled'
                          ? 'cancelled'
                          : transaction.type === 'payment'
                            ? 'paid'
                            : 'posted'
                      }
                    />
                    <span
                      className={
                        transaction.direction === 'out'
                          ? 'text-sm font-semibold tabular-nums text-destructive'
                          : transaction.direction === 'in'
                            ? 'text-sm font-semibold tabular-nums text-success'
                            : 'text-sm font-semibold tabular-nums'
                      }
                    >
                      {formatMoney(transaction.totalMinor, 'en')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/reports/sales">
          <Button variant="outline" size="sm">
            {dictionary.nav.reports}
          </Button>
        </Link>
        <Link href="/products">
          <Button variant="outline" size="sm">
            {dictionary.nav.products}
          </Button>
        </Link>
      </div>
    </div>
  );
}
