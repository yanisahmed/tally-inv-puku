import { currentBusinessDate } from './dates';

/**
 * Human-readable document numbers. The plan requires numbers that stay unique
 * under concurrent requests, so the caller must persist the generated number
 * under a unique index and retry on a duplicate-key collision.
 */

export type DocumentNumberKind =
  | 'sale'
  | 'purchase'
  | 'payment'
  | 'expense'
  | 'customerLedger'
  | 'supplierLedger';

const PREFIX_BY_KIND: Record<DocumentNumberKind, string> = {
  sale: 'INV',
  purchase: 'PUR',
  payment: 'PAY',
  expense: 'EXP',
  customerLedger: 'CL',
  supplierLedger: 'SL',
};

const SEQUENCE_WIDTH = 6;

function businessYear(date: string): string {
  return date.slice(0, 4);
}

/**
 * Build a document number such as `INV-2025-000042`.
 * `sequence` must come from an atomic counter or an in-transaction retry.
 */
export function buildDocumentNumber(kind: DocumentNumberKind, sequence: number, businessDate = currentBusinessDate()): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Document sequence must be a positive integer.');
  }

  const prefix = PREFIX_BY_KIND[kind];
  const year = businessYear(businessDate);
  const padded = String(sequence).padStart(SEQUENCE_WIDTH, '0');

  return `${prefix}-${year}-${padded}`;
}

/** Build a payment number that reflects the direction of money movement. */
export function buildPaymentNumber(direction: 'inbound' | 'outbound', sequence: number, businessDate = currentBusinessDate()): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Document sequence must be a positive integer.');
  }

  const year = businessYear(businessDate);
  const padded = String(sequence).padStart(SEQUENCE_WIDTH, '0');
  const suffix = direction === 'inbound' ? 'IN' : 'OUT';

  return `PAY-${suffix}-${year}-${padded}`;
}
