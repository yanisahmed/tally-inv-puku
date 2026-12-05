import 'server-only';

import { businessDateRange, type BusinessDate } from '@/lib/dates';
import { ExpenseModel } from '@/server/db/models/expense.model';
import { PaymentModel } from '@/server/db/models/payment.model';
import { ProductModel } from '@/server/db/models/product.model';
import { PurchaseModel } from '@/server/db/models/purchase.model';
import { SaleModel } from '@/server/db/models/sale.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { SupplierModel } from '@/server/db/models/supplier.model';

/**
 * Report service.
 *
 * Every report states its calculation basis so a merchant can tell revenue
 * from cash movement and an outstanding balance from period activity.
 */

export interface ReportAssumptions {
  inventoryValuation: 'moving_weighted_average';
  returnsIncluded: boolean;
  openingBalancesIncluded: boolean;
  cashReceiptsTreatedAsRevenue: boolean;
  businessTimezone: string;
}

/** The shared calculation basis for every report. */
export const REPORT_ASSUMPTIONS: ReportAssumptions = {
  inventoryValuation: 'moving_weighted_average',
  returnsIncluded: true,
  openingBalancesIncluded: false,
  cashReceiptsTreatedAsRevenue: false,
  businessTimezone: 'Asia/Dhaka',
};

export interface DateRangeReport {
  from: BusinessDate;
  to: BusinessDate;
  assumptions: ReportAssumptions;
}

export interface SalesReport extends DateRangeReport {
  grossMinor: number;
  returnsMinor: number;
  netMinor: number;
  discountMinor: number;
  costMinor: number;
  items: unknown[];
}

/**
 * Sales over a date range.
 *
 * Gross sales exclude returns; net sales subtract them. Cash collected is
 * deliberately absent, because a collection is not revenue.
 */
export async function buildSalesReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<SalesReport> {
  const range = businessDateRange(from, to);

  const sales = await SaleModel.find({
    businessId,
    status: { $ne: 'cancelled' },
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: -1 })
    .lean();

  let grossMinor = 0;
  let returnsMinor = 0;
  let discountMinor = 0;
  let costMinor = 0;

  for (const sale of sales) {
    if (sale.sourceType === 'sales_return') {
      returnsMinor += Math.abs(sale.totalMinor);
      costMinor += Math.abs(sale.costTotalMinor);
      continue;
    }

    if (sale.sourceType === 'sale_cancellation') {
      continue;
    }

    grossMinor += sale.totalMinor;
    discountMinor += sale.discountMinor;
    costMinor += sale.costTotalMinor;
  }

  return {
    from,
    to,
    grossMinor,
    returnsMinor,
    netMinor: grossMinor - returnsMinor,
    discountMinor,
    costMinor,
    items: sales,
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface PurchasesReport extends DateRangeReport {
  grossMinor: number;
  returnsMinor: number;
  netMinor: number;
  items: unknown[];
}

/** Purchases over a date range, net of purchase returns. */
export async function buildPurchasesReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<PurchasesReport> {
  const range = businessDateRange(from, to);

  const purchases = await PurchaseModel.find({
    businessId,
    status: { $ne: 'cancelled' },
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: -1 })
    .lean();

  let grossMinor = 0;
  let returnsMinor = 0;

  for (const purchase of purchases) {
    if (purchase.sourceType === 'purchase_return') {
      returnsMinor += Math.abs(purchase.totalMinor);
      continue;
    }

    if (purchase.sourceType === 'purchase_cancellation') {
      continue;
    }

    grossMinor += purchase.totalMinor;
  }

  return {
    from,
    to,
    grossMinor,
    returnsMinor,
    netMinor: grossMinor - returnsMinor,
    items: purchases,
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface ExpensesReport extends DateRangeReport {
  totalMinor: number;
  byCategory: Array<{ code: string; label: string; totalMinor: number }>;
  items: unknown[];
}

/** Expenses over a date range, grouped by category. */
export async function buildExpensesReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<ExpensesReport> {
  const range = businessDateRange(from, to);

  const expenses = await ExpenseModel.find({
    businessId,
    status: { $ne: 'reversed' },
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: -1 })
    .lean();

  let totalMinor = 0;
  const byCategory = new Map<string, { code: string; label: string; totalMinor: number }>();

  for (const expense of expenses) {
    totalMinor += expense.amountMinor;

    const code = expense.category?.code ?? 'other';
    const label = expense.category?.label ?? 'Other';
    const existing = byCategory.get(code);

    if (existing) {
      existing.totalMinor += expense.amountMinor;
    } else {
      byCategory.set(code, { code, label, totalMinor: expense.amountMinor });
    }
  }

  return {
    from,
    to,
    totalMinor,
    byCategory: [...byCategory.values()].sort((a, b) => b.totalMinor - a.totalMinor),
    items: expenses,
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface PaymentCollectionsReport extends DateRangeReport {
  receivedMinor: number;
  paidMinor: number;
  byMethod: Array<{ method: string; receivedMinor: number; paidMinor: number }>;
  items: unknown[];
}

/**
 * Cash movement over a date range.
 *
 * This is money in and out of the business, not revenue and not purchases.
 */
export async function buildPaymentCollectionsReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<PaymentCollectionsReport> {
  const range = businessDateRange(from, to);

  const payments = await PaymentModel.find({
    businessId,
    status: 'posted',
    businessDate: { $gte: range.gte, $lt: range.lt },
  })
    .sort({ businessDate: -1 })
    .lean();

  let receivedMinor = 0;
  let paidMinor = 0;
  const byMethod = new Map<string, { method: string; receivedMinor: number; paidMinor: number }>();

  for (const payment of payments) {
    const bucket = byMethod.get(payment.method) ?? {
      method: payment.method,
      receivedMinor: 0,
      paidMinor: 0,
    };

    if (payment.direction === 'inbound') {
      receivedMinor += payment.amountMinor;
      bucket.receivedMinor += payment.amountMinor;
    } else {
      paidMinor += payment.amountMinor;
      bucket.paidMinor += payment.amountMinor;
    }

    byMethod.set(payment.method, bucket);
  }

  return {
    from,
    to,
    receivedMinor,
    paidMinor,
    byMethod: [...byMethod.values()],
    items: payments,
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface CustomerDuesReport extends DateRangeReport {
  totalOutstandingMinor: number;
  customers: Array<{
    id: string;
    name: string;
    phone: string;
    outstandingBalanceMinor: number;
  }>;
}

/**
 * Outstanding customer receivables.
 *
 * This is a balance at a point in time, so it is not filtered by the report
 * date range.
 */
export async function buildCustomerDuesReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<CustomerDuesReport> {
  const customers = await CustomerModel.find({
    businessId,
    isArchived: false,
    outstandingBalanceMinor: { $gt: 0 },
  })
    .sort({ outstandingBalanceMinor: -1 })
    .lean();

  return {
    from,
    to,
    totalOutstandingMinor: customers.reduce((sum, customer) => sum + customer.outstandingBalanceMinor, 0),
    customers: customers.map((customer) => ({
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      outstandingBalanceMinor: customer.outstandingBalanceMinor,
    })),
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface SupplierPayablesReport extends DateRangeReport {
  totalOutstandingMinor: number;
  suppliers: Array<{
    id: string;
    name: string;
    phone: string;
    outstandingBalanceMinor: number;
  }>;
}

/** Outstanding supplier payables. */
export async function buildSupplierPayablesReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<SupplierPayablesReport> {
  const suppliers = await SupplierModel.find({
    businessId,
    isArchived: false,
    outstandingBalanceMinor: { $gt: 0 },
  })
    .sort({ outstandingBalanceMinor: -1 })
    .lean();

  return {
    from,
    to,
    totalOutstandingMinor: suppliers.reduce((sum, supplier) => sum + supplier.outstandingBalanceMinor, 0),
    suppliers: suppliers.map((supplier) => ({
      id: String(supplier._id),
      name: supplier.name,
      phone: supplier.phone,
      outstandingBalanceMinor: supplier.outstandingBalanceMinor,
    })),
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface CurrentStockReport extends DateRangeReport {
  totalQuantity: number;
  totalValueMinor: number;
  lowStockCount: number;
  productCount: number;
  items: unknown[];
}

/** Current stock quantity and estimated value. */
export async function buildCurrentStockReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<CurrentStockReport> {
  const products = await ProductModel.find({ businessId, isArchived: false })
    .sort({ name: 1 })
    .lean();

  let totalQuantity = 0;
  let totalValueMinor = 0;
  let lowStockCount = 0;

  for (const product of products) {
    totalQuantity += product.stockQuantity;
    totalValueMinor += Math.round((product.stockQuantity * product.averageCostMinor) / 1000);

    if (product.stockQuantity <= product.lowStockThreshold) {
      lowStockCount += 1;
    }
  }

  return {
    from,
    to,
    totalQuantity,
    totalValueMinor,
    lowStockCount,
    productCount: products.length,
    items: products,
    assumptions: REPORT_ASSUMPTIONS,
  };
}

export interface GrossProfitReport extends DateRangeReport {
  netSalesMinor: number;
  cogsMinor: number;
  grossProfitMinor: number;
  operatingExpensesMinor: number;
  operatingProfitMinor: number;
}

/**
 * Estimated gross profit for a period.
 *
 * Gross profit = net sales - COGS.
 * Operating profit = gross profit - posted operating expenses.
 * Cash collected and supplier payments are not expenses and never reduce
 * gross profit.
 */
export async function buildGrossProfitReport(
  businessId: string,
  from: BusinessDate,
  to: BusinessDate,
): Promise<GrossProfitReport> {
  const [sales, expenses] = await Promise.all([
    buildSalesReport(businessId, from, to),
    buildExpensesReport(businessId, from, to),
  ]);

  const cogsMinor = sales.costMinor;
  const grossProfitMinor = sales.netMinor - cogsMinor;
  const operatingExpensesMinor = expenses.totalMinor;

  return {
    from,
    to,
    netSalesMinor: sales.netMinor,
    cogsMinor,
    grossProfitMinor,
    operatingExpensesMinor,
    operatingProfitMinor: grossProfitMinor - operatingExpensesMinor,
    assumptions: REPORT_ASSUMPTIONS,
  };
}
