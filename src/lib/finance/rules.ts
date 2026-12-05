/**
 * Pure decision rules shared by the posting services.
 *
 * These live outside the services so the financial rules can be exercised
 * without a database connection.
 */

/** Document status shared by sales and purchases. */
export type DocumentStatus = 'posted' | 'cancelled' | 'partially_returned' | 'returned';

export interface ReturnableLine {
  /** Quantity originally sold or purchased, scaled by 1000. */
  quantity: number;
  /** Quantity already returned on previous returns, scaled by 1000. */
  returnedQuantity?: number;
}

/**
 * Resolve the status of the original document after a return is posted.
 *
 * A document whose every line is fully returned reaches the terminal
 * `returned` state. A document with only some lines returned is
 * `partially_returned`. A document with no returned lines keeps its status.
 */
export function resolveStatusAfterReturn(
  currentStatus: string,
  lines: ReturnableLine[],
  returnedQuantities: Map<number, number>,
): DocumentStatus {
  const fullyReturned = lines.every((line, index) => {
    const totalReturned = (line.returnedQuantity ?? 0) + (returnedQuantities.get(index) ?? 0);
    return totalReturned >= line.quantity;
  });

  if (fullyReturned) {
    return 'returned';
  }

  if (returnedQuantities.size > 0) {
    return 'partially_returned';
  }

  return currentStatus as DocumentStatus;
}

export type StockStatus = 'low' | 'out' | 'available';

/**
 * Classify a product's stock against its own low-stock threshold.
 *
 * `quantity` and `threshold` are scaled integers (multiplied by 1000).
 */
export function classifyStockStatus(quantity: number, threshold: number): StockStatus {
  if (quantity <= 0) {
    return 'out';
  }

  if (quantity <= threshold) {
    return 'low';
  }

  return 'available';
}
