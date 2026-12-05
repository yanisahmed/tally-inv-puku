import 'server-only';

import { ExpenseModel } from '@/server/db/models/expense.model';
import { PaymentModel } from '@/server/db/models/payment.model';
import { ProductModel } from '@/server/db/models/product.model';
import { PurchaseModel } from '@/server/db/models/purchase.model';
import { SaleModel } from '@/server/db/models/sale.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { calculateGrossProfit } from '@/lib/finance/transactions';
import { businessDateRange, currentBusinessDate, type BusinessDate } from '@/lib/dates';
import { estimateStockValue } from '@/lib/finance/cost';

/**
 * Dashboard aggregation service.
 *
 * Every figure comes from posted records only. The response keeps revenue,
 * cash movement, outstanding balances, inventory and profit strictly apart so
 * a collection is never shown as revenue and an expense is never shown as
 * inventory cost.
 */

export interface DashboardResult {
  date: BusinessDate;
  sales: {
    grossMinor: number;
    returnsMinor: number;
    netMinor: number;
  };
  purchases: {
    grossMinor: number;
    returnsMinor: number;
    netMinor: number;
  };
  expenses: {
    totalMinor: number;
  };
  cashFlow: {
    receivedMinor: number;
    paidMinor: number;
  };
  balances: {
    customerReceivableMinor: number;
    supplierPayableMinor: number;
  };
  inventory: {
    quantity: number;
    valueMinor: number;
    lowStockCount: number;
    productCount: number;
  };
  profit: {
    grossProfitMinor: number;
    operatingProfitMinor: number;
  };
  recentTransactions: RecentTransaction[];
}

export interface RecentTransaction {
  id: string;
  type: 'sale' | 'purchase' | 'payment' | 'expense';
  reference: string;
  businessDate: string;
  totalMinor: number;
  direction: 'in' | 'out' | 'neutral';
  status: string;
  partyName: string | null;
}

/** Build the dashboard for a business on a given business date. */
export async function buildDashboard(
  businessId: string,
  date: BusinessDate = currentBusinessDate(),
): Promise<DashboardResult> {
  const range = businessDateRange(date, date);

  const [sales, purchases, expenses, payments, customers, suppliers, products] = await Promise.all([
    // Sales: gross totals exclude returns, which are negative documents.
    SaleModel.find({
      businessId,
      status: { $ne: 'cancelled' },
      businessDate: { $gte: range.gte, $lt: range.lt },
    })
      .select('sourceType totalMinor costTotalMinor')
      .lean<Array<{ sourceType: string; totalMinor: number; costTotalMinor: number }>>(),

    PurchaseModel.find({
      businessId,
      status: { $ne: 'cancelled' },
      businessDate: { $gte: range.gte, $lt: range.lt },
    })
      .select('sourceType totalMinor')
      .lean<Array<{ sourceType: string; totalMinor: number }>>(),

    ExpenseModel.find({
      businessId,
      status: 'posted',
      businessDate: { $gte: range.gte, $lt: range.lt },
    })
      .select('amountMinor')
      .lean<Array<{ amountMinor: number }>>(),

    PaymentModel.find({
      businessId,
      status: 'posted',
      businessDate: { $gte: range.gte, $lt: range.lt },
    })
      .select('direction amountMinor')
      .lean<Array<{ direction: string; amountMinor: number }>>(),

    CustomerModel.find({ businessId, isArchived: false })
      .select('outstandingBalanceMinor')
      .lean<Array<{ outstandingBalanceMinor: number }>>(),

    SupplierModel.find({ businessId, isArchived: false })
      .select('outstandingBalanceMinor')
      .lean<Array<{ outstandingBalanceMinor: number }>>(),

    ProductModel.find({ businessId, isArchived: false })
      .select('stockQuantity inventoryValueMinor averageCostMinor lowStockThreshold')
      .lean<
        Array<{
          stockQuantity: number;
          inventoryValueMinor: number;
          averageCostMinor: number;
          lowStockThreshold: number;
        }>
      >(),
  ]);

  // Revenue counts only real sales. Returns and cancellations are separate.
  const grossSalesMinor = sales
    .filter((sale) => sale.sourceType === 'sale')
    .reduce((total, sale) => total + sale.totalMinor, 0);

  const salesReturnsMinor = Math.abs(
    sales
      .filter((sale) => sale.sourceType === 'sales_return')
      .reduce((total, sale) => total + sale.totalMinor, 0),
  );

  const cogsMinor = Math.abs(
    sales
      .filter((sale) => sale.sourceType === 'sale')
      .reduce((total, sale) => total + sale.costTotalMinor, 0),
  );

  const grossPurchasesMinor = purchases
    .filter((purchase) => purchase.sourceType === 'purchase')
    .reduce((total, purchase) => total + purchase.totalMinor, 0);

  const purchaseReturnsMinor = Math.abs(
    purchases
      .filter((purchase) => purchase.sourceType === 'purchase_return')
      .reduce((total, purchase) => total + purchase.totalMinor, 0),
  );

  const expensesMinor = expenses.reduce((total, expense) => total + expense.amountMinor, 0);

  // Cash movement is the sum of the posted payments, not the revenue.
  const receivedMinor = payments
    .filter((payment) => payment.direction === 'inbound')
    .reduce((total, payment) => total + payment.amountMinor, 0);

  const paidMinor = payments
    .filter((payment) => payment.direction === 'outbound')
    .reduce((total, payment) => total + payment.amountMinor, 0);

  const customerReceivableMinor = customers.reduce(
    (total, customer) => total + customer.outstandingBalanceMinor,
    0,
  );

  const supplierPayableMinor = suppliers.reduce(
    (total, supplier) => total + supplier.outstandingBalanceMinor,
    0,
  );

  const inventoryQuantity = products.reduce((total, product) => total + product.stockQuantity, 0);
  const inventoryValueMinor = products.reduce(
    (total, product) => total + estimateStockValue(product.stockQuantity, product.averageCostMinor),
    0,
  );
  const lowStockCount = products.filter(
    (product) => product.stockQuantity <= product.lowStockThreshold,
  ).length;

  const profit = calculateGrossProfit({
    grossSalesMinor,
    salesReturnsMinor,
    cogsMinor,
    operatingExpensesMinor: expensesMinor,
  });

  const recentTransactions = await loadRecentTransactions(businessId);

  return {
    date,
    sales: {
      grossMinor: grossSalesMinor,
      returnsMinor: salesReturnsMinor,
      netMinor: grossSalesMinor - salesReturnsMinor,
    },
    purchases: {
      grossMinor: grossPurchasesMinor,
      returnsMinor: purchaseReturnsMinor,
      netMinor: grossPurchasesMinor - purchaseReturnsMinor,
    },
    expenses: { totalMinor: expensesMinor },
    cashFlow: { receivedMinor, paidMinor },
    balances: { customerReceivableMinor, supplierPayableMinor },
    inventory: {
      quantity: inventoryQuantity,
      valueMinor: inventoryValueMinor,
      lowStockCount,
      productCount: products.length,
    },
    profit: {
      grossProfitMinor: profit.grossProfitMinor,
      operatingProfitMinor: profit.operatingProfitMinor,
    },
    recentTransactions,
  };
}

/** Load the most recent posted transactions for the dashboard list. */
async function loadRecentTransactions(businessId: string): Promise<RecentTransaction[]> {
  const [sales, purchases, payments, expenses] = await Promise.all([
    SaleModel.find({ businessId, status: { $ne: 'cancelled' } })
      .sort({ businessDate: -1, createdAt: -1 })
      .limit(5)
      .populate<{ customerId: { name: string } | null }>('customerId', 'name')
      .lean<
        Array<{
          _id: unknown;
          saleNumber: string;
          businessDate: Date;
          totalMinor: number;
          status: string;
          sourceType: string;
          customerId: { name: string } | null;
        }>
      >(),

    PurchaseModel.find({ businessId, status: { $ne: 'cancelled' } })
      .sort({ businessDate: -1, createdAt: -1 })
      .limit(5)
      .populate<{ supplierId: { name: string } }>('supplierId', 'name')
      .lean<
        Array<{
          _id: unknown;
          purchaseNumber: string;
          businessDate: Date;
          totalMinor: number;
          status: string;
          sourceType: string;
          supplierId: { name: string };
        }>
      >(),

    PaymentModel.find({ businessId, status: 'posted' })
      .sort({ businessDate: -1, createdAt: -1 })
      .limit(5)
      .lean<
        Array<{
          _id: unknown;
          paymentNumber: string;
          businessDate: Date;
          amountMinor: number;
          direction: string;
          status: string;
        }>
      >(),

    ExpenseModel.find({ businessId, status: 'posted' })
      .sort({ businessDate: -1, createdAt: -1 })
      .limit(5)
      .lean<
        Array<{
          _id: unknown;
          expenseNumber: string;
          businessDate: Date;
          amountMinor: number;
          status: string;
        }>
      >(),
  ]);

  const transactions: RecentTransaction[] = [
    ...sales.map((sale) => ({
      id: String(sale._id),
      type: 'sale' as const,
      reference: sale.saleNumber,
      businessDate: sale.businessDate.toISOString().slice(0, 10),
      totalMinor: sale.totalMinor,
      direction: (sale.totalMinor >= 0 ? 'in' : 'out') as 'in' | 'out',
      status: sale.status,
      partyName: sale.customerId?.name ?? null,
    })),
    ...purchases.map((purchase) => ({
      id: String(purchase._id),
      type: 'purchase' as const,
      reference: purchase.purchaseNumber,
      businessDate: purchase.businessDate.toISOString().slice(0, 10),
      totalMinor: purchase.totalMinor,
      direction: 'out' as const,
      status: purchase.status,
      partyName: purchase.supplierId?.name ?? null,
    })),
    ...payments.map((payment) => ({
      id: String(payment._id),
      type: 'payment' as const,
      reference: payment.paymentNumber,
      businessDate: payment.businessDate.toISOString().slice(0, 10),
      totalMinor: payment.amountMinor,
      direction: (payment.direction === 'inbound' ? 'in' : 'out') as 'in' | 'out',
      status: payment.status,
      partyName: null,
    })),
    ...expenses.map((expense) => ({
      id: String(expense._id),
      type: 'expense' as const,
      reference: expense.expenseNumber,
      businessDate: expense.businessDate.toISOString().slice(0, 10),
      totalMinor: expense.amountMinor,
      direction: 'out' as const,
      status: expense.status,
      partyName: null,
    })),
  ];

  return transactions
    .sort((left, right) => (left.businessDate < right.businessDate ? 1 : left.businessDate > right.businessDate ? -1 : 0))
    .slice(0, 8);
}
