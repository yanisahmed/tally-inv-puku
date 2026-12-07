'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Button, Card, DataTable, EmptyState, Skeleton } from '@/components/ui';
import { useQuery } from '@/hooks/use-query';
import { api } from '@/lib/api-client';
import { formatMoney } from '@/lib/format';
import { useDictionary } from '@/locales/provider';

interface StatementEntry {
  id: string;
  businessDate: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  balanceAfterMinor: number;
  entryType: string;
  notes: string | null;
}

interface StatementView {
  openingBalanceMinor: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  closingBalanceMinor: number;
  from: string;
  to: string;
  entries: StatementEntry[];
  customer?: { id: string; name: string; phone: string };
  supplier?: { id: string; name: string; phone: string };
}

interface StatementProps {
  /** API path of the statement endpoint. */
  endpoint: string;
  /** Label of the counterparty kind, used in the heading. */
  partyLabel: string;
  /** Path back to the counterparty ledger. */
  backHref: string;
  /** Path back to the counterparty list. */
  backListHref: string;
  /** Start of the default period, resolved on the server. */
  initialFrom: string;
  /** End of the default period, resolved on the server. */
  initialTo: string;
}

/**
 * Printable account statement.
 *
 * The opening balance is shown separately from the period activity so the
 * merchant can hand this to a customer or supplier without ambiguity.
 */
export default function StatementPage({
  endpoint,
  partyLabel,
  backHref,
  backListHref,
  initialFrom,
  initialTo,
}: StatementProps) {
  const dictionary = useDictionary();

  // The default period comes from the server because the current time cannot
  // be read while the client tree is prerendered.
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [applied, setApplied] = useState({ from: initialFrom, to: initialTo });

  const { data, error, isLoading } = useQuery<StatementView>(
    (signal) =>
      api.get<StatementView>(`${endpoint}?from=${applied.from}&to=${applied.to}`, { signal }),
    [endpoint, applied.from, applied.to],
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={backListHref} className="text-xs font-medium text-muted-foreground">
            ← {partyLabel}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {dictionary.ledger.title} · {partyLabel}
          </h1>
          {data ? (
            <p className="text-sm text-muted-foreground">
              {(data.customer ?? data.supplier)?.name}
              {' · '}
              <span className="tabular-nums">{(data.customer ?? data.supplier)?.phone}</span>
            </p>
          ) : null}
        </div>

        <Link href={backHref}>
          <Button variant="outline" size="sm">
            {dictionary.ledger.title}
          </Button>
        </Link>
      </header>

      <Card className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label
            htmlFor="statement-from"
            className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            {dictionary.ledger.date}
          </label>
          <input
            id="statement-from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="statement-to"
            className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            {dictionary.ledger.date}
          </label>
          <input
            id="statement-to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="h-11 rounded-lg border border-border bg-surface px-3 text-sm"
          />
        </div>

        <Button onClick={() => setApplied({ from, to })}>{dictionary.actions.apply}</Button>
        <Button variant="outline" onClick={() => window.print()}>
          {dictionary.actions.print}
        </Button>
      </Card>

      {error ? (
        <Card className="p-6">
          <p role="alert" className="text-sm font-medium text-destructive">
            {error.message}
          </p>
        </Card>
      ) : null}

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="flex flex-col gap-1 p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {dictionary.ledger.openingBalance}
              </p>
              <p className="text-xl font-semibold tabular-nums">
                {formatMoney(data.openingBalanceMinor, 'en')}
              </p>
            </Card>

            <Card className="flex flex-col gap-1 p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {dictionary.ledger.debit}
              </p>
              <p className="text-xl font-semibold tabular-nums text-info">
                {formatMoney(data.totalDebitMinor, 'en')}
              </p>
            </Card>

            <Card className="flex flex-col gap-1 p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {dictionary.ledger.credit}
              </p>
              <p className="text-xl font-semibold tabular-nums text-success">
                {formatMoney(data.totalCreditMinor, 'en')}
              </p>
            </Card>

            <Card className="flex flex-col gap-1 p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {dictionary.ledger.closingBalance}
              </p>
              <p className="text-xl font-semibold tabular-nums text-primary-strong">
                {formatMoney(data.closingBalanceMinor, 'en')}
              </p>
            </Card>
          </div>

          <Card className="overflow-x-auto p-0">
            {data.entries.length === 0 ? (
              <div className="p-4">
                <EmptyState title={dictionary.ledger.title} />
              </div>
            ) : (
              <DataTable>
                <thead>
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      {dictionary.ledger.date}
                    </th>
                    <th scope="col" className="px-4 py-3 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      {dictionary.ledger.description}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right text-xs uppercase tracking-wide text-muted-foreground">
                      {dictionary.ledger.debit}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right text-xs uppercase tracking-wide text-muted-foreground">
                      {dictionary.ledger.credit}
                    </th>
                    <th scope="col" className="px-4 py-3 text-right text-xs uppercase tracking-wide text-muted-foreground">
                      {dictionary.ledger.balance}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((entry) => (
                    <tr key={entry.id} className="border-t border-border">
                      <td className="px-4 py-3 text-sm tabular-nums">{entry.businessDate}</td>
                      <td className="px-4 py-3 text-sm">{entry.notes ?? entry.entryType}</td>
                      <td className="px-4 py-3 text-right text-sm tabular-nums text-info">
                        {entry.direction === 'debit' ? formatMoney(entry.amountMinor, 'en') : '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-sm tabular-nums text-success">
                        {entry.direction === 'credit' ? formatMoney(entry.amountMinor, 'en') : '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-medium tabular-nums">
                        {formatMoney(entry.balanceAfterMinor, 'en')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
