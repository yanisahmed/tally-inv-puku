import { z } from 'zod';

import { withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { businessDateSchema } from '@/server/validation/schemas';
import { NotFoundError, ValidationError } from '@/server/errors';
import { buildCsv, csvHeaders, withBom } from '@/lib/csv';
import { formatMoney } from '@/lib/format';
import {
  buildCustomerDuesReport,
  buildCurrentStockReport,
  buildExpensesReport,
  buildGrossProfitReport,
  buildPaymentCollectionsReport,
  buildPurchasesReport,
  buildSalesReport,
  buildSupplierPayablesReport,
} from '@/server/services/report-service';

/**
 * CSV export for the supported reports.
 *
 * The exported values are the same figures the screen shows, so a merchant
 * reconciling against a printed report sees identical numbers.
 */

const querySchema = z.object({
  from: businessDateSchema,
  to: businessDateSchema,
});

type ReportId =
  | 'sales'
  | 'purchases'
  | 'expenses'
  | 'customer-dues'
  | 'supplier-payables'
  | 'payment-collections'
  | 'current-stock'
  | 'gross-profit';

export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ reportId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { reportId } = await context.params;
    const query = parseQuery(request, querySchema);

    if (query.from > query.to) {
      throw new ValidationError('The start date must not be after the end date.', [
        { field: 'from', message: 'The start date must not be after the end date.' },
      ]);
    }

    const { businessId } = requestContext;
    let csv: string;
    let filename: string;

    switch (reportId as ReportId) {
      case 'sales': {
        const report = await buildSalesReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Sale number', 'Date', 'Subtotal', 'Discount', 'Total', 'Cost', 'Status'],
          report.items.map((item) => {
            const sale = item as {
              saleNumber: string;
              businessDate: Date;
              subtotalMinor: number;
              discountMinor: number;
              totalMinor: number;
              costTotalMinor: number;
              status: string;
            };

            return [
              sale.saleNumber,
              sale.businessDate.toISOString().slice(0, 10),
              formatMoney(sale.subtotalMinor, 'en'),
              formatMoney(sale.discountMinor, 'en'),
              formatMoney(sale.totalMinor, 'en'),
              formatMoney(sale.costTotalMinor, 'en'),
              sale.status,
            ];
          }),
        );
        filename = `sales-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'purchases': {
        const report = await buildPurchasesReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Purchase number', 'Date', 'Total', 'Paid', 'Payable', 'Status'],
          report.items.map((item) => {
            const purchase = item as {
              purchaseNumber: string;
              businessDate: Date;
              totalMinor: number;
              paidMinor: number;
              payableMinor: number;
              status: string;
            };

            return [
              purchase.purchaseNumber,
              purchase.businessDate.toISOString().slice(0, 10),
              formatMoney(purchase.totalMinor, 'en'),
              formatMoney(purchase.paidMinor, 'en'),
              formatMoney(purchase.payableMinor, 'en'),
              purchase.status,
            ];
          }),
        );
        filename = `purchases-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'expenses': {
        const report = await buildExpensesReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Category', 'Label', 'Amount', 'Count'],
          report.byCategory.map((category) => [
            category.code,
            category.label,
            formatMoney(category.totalMinor, 'en'),
            '',
          ]),
        );
        filename = `expenses-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'customer-dues': {
        const report = await buildCustomerDuesReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Customer', 'Phone', 'Outstanding'],
          report.customers.map((customer) => [
            customer.name,
            customer.phone,
            formatMoney(customer.outstandingBalanceMinor, 'en'),
          ]),
        );
        filename = `customer-dues-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'supplier-payables': {
        const report = await buildSupplierPayablesReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Supplier', 'Phone', 'Outstanding'],
          report.suppliers.map((supplier) => [
            supplier.name,
            supplier.phone,
            formatMoney(supplier.outstandingBalanceMinor, 'en'),
          ]),
        );
        filename = `supplier-payables-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'payment-collections': {
        const report = await buildPaymentCollectionsReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Method', 'Received', 'Paid'],
          report.byMethod.map((method) => [
            method.method,
            formatMoney(method.receivedMinor, 'en'),
            formatMoney(method.paidMinor, 'en'),
          ]),
        );
        filename = `payment-collections-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'current-stock': {
        const report = await buildCurrentStockReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Product', 'SKU', 'Unit', 'Stock', 'Average cost', 'Stock value'],
          report.items.map((item) => {
            const product = item as {
              name: string;
              sku: string;
              unit: string;
              stockQuantity: number;
              averageCostMinor: number;
            };

            return [
              product.name,
              product.sku,
              product.unit,
              String(product.stockQuantity / 1000),
              formatMoney(product.averageCostMinor, 'en'),
              formatMoney(Math.round((product.stockQuantity * product.averageCostMinor) / 1000), 'en'),
            ];
          }),
        );
        filename = `current-stock-${query.from}-to-${query.to}.csv`;
        break;
      }

      case 'gross-profit': {
        const report = await buildGrossProfitReport(businessId, query.from, query.to);
        csv = buildCsv(
          ['Measure', 'Amount'],
          [
            ['Net sales', formatMoney(report.netSalesMinor, 'en')],
            ['Cost of goods sold', formatMoney(report.cogsMinor, 'en')],
            ['Gross profit', formatMoney(report.grossProfitMinor, 'en')],
            ['Operating expenses', formatMoney(report.operatingExpensesMinor, 'en')],
            ['Operating profit', formatMoney(report.operatingProfitMinor, 'en')],
          ],
        );
        filename = `gross-profit-${query.from}-to-${query.to}.csv`;
        break;
      }

      default:
        throw new NotFoundError('This report cannot be exported.');
    }

    return new Response(withBom(csv), {
      status: 200,
      headers: {
        ...csvHeaders(filename),
        'x-request-id': requestContext.requestId,
      },
    });
  },
);
