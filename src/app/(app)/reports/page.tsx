'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Card } from '@/components/ui';
import { formatBusinessDate } from '@/lib/dates';
import { currentBusinessDate } from '@/lib/dates';
import { useDictionary } from '@/locales/provider';

/**
 * Report index.
 *
 * Every report states its calculation basis so a merchant cannot misread a
 * collection as revenue or an expense as inventory cost.
 */
export default function ReportsPage() {
  const dictionary = useDictionary();
  const today = currentBusinessDate();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  const reports = [
    { id: 'sales', label: dictionary.nav.sales, note: dictionary.dashboard.revenueNote },
    { id: 'purchases', label: dictionary.nav.purchases, note: dictionary.dashboard.cashNote },
    { id: 'expenses', label: dictionary.nav.expenses, note: dictionary.dashboard.profitNote },
    { id: 'customer-dues', label: dictionary.dashboard.customerReceivables, note: dictionary.dashboard.receivableNote },
    { id: 'supplier-payables', label: dictionary.dashboard.supplierPayables, note: dictionary.dashboard.payableNote },
    { id: 'payment-collections', label: dictionary.nav.payments, note: dictionary.dashboard.cashNote },
    { id: 'current-stock', label: dictionary.dashboard.inventoryValue, note: dictionary.dashboard.lowStockProducts },
    { id: 'gross-profit', label: dictionary.dashboard.estimatedGrossProfit, note: dictionary.dashboard.profitNote },
  ];

  const rangeQuery = `from=${from}&to=${to}`;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.reports}</h1>

      <Card className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {dictionary.common.today}
            <input
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
              className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {dictionary.common.today}
            <input
              type="date"
              value={to}
              min={from}
              max={today}
              onChange={(event) => setTo(event.target.value)}
              className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
            />
          </label>
        </div>

        <p className="text-xs text-muted-foreground">
          {formatBusinessDate(from, 'en')} → {formatBusinessDate(to, 'en')}
        </p>
      </Card>

      <ul className="grid gap-3 sm:grid-cols-2">
        {reports.map((report) => (
          <li key={report.id}>
            <Link
              href={`/api/reports/${report.id}/export?${rangeQuery}`}
              className="flex h-full flex-col gap-1 rounded-lg border border-border bg-surface p-4 transition-colors hover:bg-surface-muted"
            >
              <span className="text-sm font-medium">{report.label}</span>
              <span className="text-xs text-muted-foreground">{report.note}</span>
              <span className="mt-1 text-xs font-medium text-primary-strong">
                {dictionary.actions.export}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
