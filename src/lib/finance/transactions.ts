import { multiplyPriceByQuantity, sumMinor } from '@/lib/money';

/**
 * Pure financial calculations for sales and purchases.
 *
 * These functions implement the plan's formulas exactly and are shared by the
 * posting services, the dashboard, and the reports so a number is never
 * derived twice with two different rules.
 */

export interface SaleLineInput {
  quantity: string | number;
  unitPriceMinor: number;
  discountMinor: number;
}

export interface SaleLineResult {
  quantity: string;
  unitPriceMinor: number;
  discountMinor: number;
  lineTotalMinor: number;
}

export interface SaleTotals {
  lines: SaleLineResult[];
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
}

/**
 * Compute line totals for a sale.
 *
 * lineTotal = round(unitPrice x quantity) - line discount.
 * The line total can never be negative.
 */
export function calculateSaleLines(lines: SaleLineInput[]): SaleLineResult[] {
  return lines.map((line) => {
    const grossLineMinor = multiplyPriceByQuantity(line.unitPriceMinor, line.quantity);

    if (line.discountMinor < 0) {
      throw new Error('A line discount cannot be negative.');
    }

    if (line.discountMinor > grossLineMinor) {
      throw new Error('A line discount cannot exceed the line total.');
    }

    return {
      quantity: String(line.quantity),
      unitPriceMinor: line.unitPriceMinor,
      discountMinor: line.discountMinor,
      lineTotalMinor: grossLineMinor - line.discountMinor,
    };
  });
}

/**
 * Total a sale.
 *
 * subtotal = sum of gross line totals
 * total = subtotal - discount
 */
export function calculateSaleTotals(lines: SaleLineInput[]): SaleTotals {
  // Validate each line first so an over-discounted line reports the precise reason.
  const calculatedLines = calculateSaleLines(lines);

  const grossLines = lines.map((line) => multiplyPriceByQuantity(line.unitPriceMinor, line.quantity));
  const subtotalMinor = sumMinor(grossLines);

  const lineDiscountMinor = sumMinor(lines.map((line) => line.discountMinor));

  if (lineDiscountMinor > subtotalMinor) {
    throw new Error('The total discount cannot exceed the sale subtotal.');
  }

  const totalMinor = subtotalMinor - lineDiscountMinor;

  if (totalMinor < 0) {
    throw new Error('The sale total cannot be negative.');
  }

  return {
    lines: calculatedLines,
    subtotalMinor,
    discountMinor: lineDiscountMinor,
    totalMinor,
  };
}

export interface PaymentSplit {
  paidMinor: number;
  receivableMinor: number;
}

/**
 * Split a sale total into the collected amount and the receivable increase.
 *
 * receivable = max(total - paid, 0)
 * A paid amount above the total is rejected rather than creating an
 * unrecognised overpayment.
 */
export function splitSalePayment(totalMinor: number, paidMinor: number): PaymentSplit {
  if (paidMinor < 0) {
    throw new Error('The collected amount cannot be negative.');
  }

  if (paidMinor > totalMinor) {
    throw new Error('The collected amount cannot exceed the sale total.');
  }

  return { paidMinor, receivableMinor: totalMinor - paidMinor };
}

export interface PurchaseTotals extends SaleTotals {
  payableMinor: number;
}

/**
 * Total a purchase. Purchases use a cost per unit rather than a selling price,
 * but the arithmetic is identical to a sale.
 */
export function calculatePurchaseTotals(lines: SaleLineInput[]): PurchaseTotals {
  const totals = calculateSaleTotals(lines);
  return { ...totals, payableMinor: totals.totalMinor };
}

/**
 * Split a purchase total into the paid amount and the supplier payable.
 *
 * payable = max(total - paid, 0)
 */
export function splitPurchasePayment(totalMinor: number, paidMinor: number): PaymentSplit {
  if (paidMinor < 0) {
    throw new Error('The paid amount cannot be negative.');
  }

  if (paidMinor > totalMinor) {
    throw new Error('The paid amount cannot exceed the purchase total.');
  }

  return { paidMinor, receivableMinor: totalMinor - paidMinor };
}

export interface GrossProfitResult {
  grossSalesMinor: number;
  salesReturnsMinor: number;
  netSalesMinor: number;
  cogsMinor: number;
  grossProfitMinor: number;
  operatingExpensesMinor: number;
  operatingProfitMinor: number;
}

/**
 * Estimated gross profit for a period.
 *
 * net sales = gross sales - sales returns
 * gross profit = net sales - COGS
 * operating profit = gross profit - operating expenses
 *
 * Purchase payments, supplier payments and customer receipts are excluded:
 * they are cash movements, not revenue or expenses.
 */
export function calculateGrossProfit(input: {
  grossSalesMinor: number;
  salesReturnsMinor: number;
  cogsMinor: number;
  operatingExpensesMinor: number;
}): GrossProfitResult {
  const netSalesMinor = input.grossSalesMinor - input.salesReturnsMinor;
  const grossProfitMinor = netSalesMinor - input.cogsMinor;
  const operatingProfitMinor = grossProfitMinor - input.operatingExpensesMinor;

  return {
    grossSalesMinor: input.grossSalesMinor,
    salesReturnsMinor: input.salesReturnsMinor,
    netSalesMinor,
    cogsMinor: input.cogsMinor,
    grossProfitMinor,
    operatingExpensesMinor: input.operatingExpensesMinor,
    operatingProfitMinor,
  };
}
