import type { ReactNode } from 'react';

import { Badge, Card, type BadgeProps } from '@/components/ui';
import { formatMoney, formatQuantity } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Semantic financial presentation components.
 *
 * Direction is never carried by colour alone: every metric keeps a text
 * label and, where relevant, an icon glyph.
 */

export type MetricTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';

const TONE_SURFACE: Record<MetricTone, string> = {
  neutral: 'border-border bg-surface',
  success: 'border-success/25 bg-success-soft',
  warning: 'border-warning/25 bg-warning-soft',
  danger: 'border-destructive/25 bg-destructive-soft',
  info: 'border-info/25 bg-info-soft',
  primary: 'border-primary/25 bg-primary-soft',
};

const TONE_VALUE: Record<MetricTone, string> = {
  neutral: 'text-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
  info: 'text-info',
  primary: 'text-primary-strong',
};

export interface MetricCardProps {
  label: string;
  valueMinor?: number;
  value?: string;
  tone?: MetricTone;
  icon?: ReactNode;
  hint?: string;
  className?: string;
}

/**
 * A single dashboard metric. `valueMinor` formats BDT; pass `value` for
 * quantities and counts.
 */
export function MetricCard({
  label,
  valueMinor,
  value,
  tone = 'neutral',
  icon,
  hint,
  className,
}: MetricCardProps) {
  const display = value ?? (valueMinor === undefined ? '—' : formatMoney(valueMinor, 'en'));

  return (
    <Card className={cn('flex flex-col gap-2', TONE_SURFACE[tone], className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {icon ? <span aria-hidden="true">{icon}</span> : null}
      </div>
      <p className={cn('text-2xl font-semibold tabular-nums tracking-tight', TONE_VALUE[tone])}>
        {display}
      </p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </Card>
  );
}

export type StatusKind = 'posted' | 'cancelled' | 'returned' | 'credit' | 'partial' | 'paid' | 'low' | 'out';

const STATUS: Record<StatusKind, { label: string; tone: BadgeProps['tone']; mark: string }> = {
  posted: { label: 'Posted', tone: 'success', mark: '●' },
  cancelled: { label: 'Cancelled', tone: 'danger', mark: '✕' },
  returned: { label: 'Returned', tone: 'warning', mark: '↩' },
  credit: { label: 'Credit', tone: 'info', mark: '⏱' },
  partial: { label: 'Partial', tone: 'warning', mark: '◐' },
  paid: { label: 'Paid', tone: 'success', mark: '✓' },
  low: { label: 'Low stock', tone: 'warning', mark: '!' },
  out: { label: 'Out of stock', tone: 'danger', mark: '×' },
};

/** Compact status chip with a non-colour marker. */
export function StatusChip({ kind, label }: { kind: StatusKind; label?: string }) {
  const config = STATUS[kind];

  return (
    <Badge tone={config.tone}>
      <span aria-hidden="true">{config.mark}</span>
      <span>{label ?? config.label}</span>
    </Badge>
  );
}

export interface BalanceSummaryProps {
  name: string;
  phone?: string;
  outstandingLabel: string;
  outstandingMinor: number;
  secondary?: { label: string; valueMinor: number }[];
  actions?: ReactNode;
}

/**
 * Customer or supplier header. The outstanding balance is the primary metric;
 * totals billed and paid are secondary.
 */
export function BalanceSummary({
  name,
  phone,
  outstandingLabel,
  outstandingMinor,
  secondary = [],
  actions,
}: BalanceSummaryProps) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{name}</h2>
          {phone ? <p className="text-sm text-muted-foreground">{phone}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>

      <div className="flex flex-wrap items-end gap-6">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {outstandingLabel}
          </p>
          <p className="text-3xl font-semibold tabular-nums tracking-tight text-primary-strong">
            {formatMoney(outstandingMinor, 'en')}
          </p>
        </div>
        {secondary.map((item) => (
          <div key={item.label}>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {item.label}
            </p>
            <p className="text-lg font-medium tabular-nums">{formatMoney(item.valueMinor, 'en')}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * Low-stock indicator. Uses an icon, a label and a colour so the state is
 * readable without relying on hue.
 */
export function LowStockIndicator({
  quantity,
  threshold,
  unit,
}: {
  quantity: number;
  threshold: number;
  unit: string;
}) {
  const isOut = quantity <= 0;
  const tone = isOut ? 'danger' : 'warning';

  return (
    <Badge tone={tone}>
      <span aria-hidden="true">{isOut ? '×' : '!'}</span>
      <span>
        {isOut
          ? `Out of stock · ${formatQuantity(quantity, 'en')} ${unit}`
          : `Low · ${formatQuantity(quantity, 'en')} ${unit} left`}
      </span>
      <span className="sr-only">Threshold {formatQuantity(threshold, 'en')} {unit}</span>
    </Badge>
  );
}

export interface TransactionTotalsProps {
  subtotalMinor: number;
  discountMinor?: number;
  totalMinor: number;
  paidMinor?: number;
  dueMinor?: number;
  costTotalMinor?: number;
}

/** Transaction totals block used by sale and purchase summaries. */
export function TransactionTotals({
  subtotalMinor,
  discountMinor = 0,
  totalMinor,
  paidMinor,
  dueMinor,
  costTotalMinor,
}: TransactionTotalsProps) {
  const rows: { label: string; value: string; emphasis?: boolean; tone?: 'success' | 'danger' }[] = [
    { label: 'Subtotal', value: formatMoney(subtotalMinor, 'en') },
  ];

  if (discountMinor > 0) {
    rows.push({ label: 'Discount', value: `− ${formatMoney(discountMinor, 'en')}` });
  }

  rows.push({ label: 'Total', value: formatMoney(totalMinor, 'en'), emphasis: true });

  if (paidMinor !== undefined) {
    rows.push({ label: 'Paid', value: formatMoney(paidMinor, 'en'), tone: 'success' });
  }

  if (dueMinor !== undefined && dueMinor > 0) {
    rows.push({ label: 'Due', value: formatMoney(dueMinor, 'en'), tone: 'danger' });
  }

  if (costTotalMinor !== undefined) {
    rows.push({ label: 'Cost of goods', value: formatMoney(costTotalMinor, 'en') });
  }

  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn(
            'flex items-baseline justify-between gap-4',
            row.emphasis && 'border-t border-border pt-1.5',
          )}
        >
          <dt className={cn('text-sm', row.emphasis ? 'font-medium' : 'text-muted-foreground')}>
            {row.label}
          </dt>
          <dd
            className={cn(
              'tabular-nums',
              row.emphasis ? 'text-lg font-semibold' : 'text-sm',
              row.tone === 'success' && 'text-success',
              row.tone === 'danger' && 'text-destructive',
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
