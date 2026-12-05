import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, paginationQuerySchema } from '@/server/validation/schemas';
import { ProductModel } from '@/server/db/models/product.model';

const querySchema = paginationQuerySchema.extend({
  categoryId: objectIdSchema.optional(),
  stockStatus: z.enum(['low', 'out', 'available']).optional(),
  search: z.string().trim().max(120).optional(),
});

/**
 * Current stock report.
 *
 * Reads the maintained product projection, which the inventory service keeps
 * in step with the stock movement ledger.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  const filter: Record<string, unknown> = { businessId: context.businessId, isArchived: false };

  if (query.categoryId) {
    filter.categoryId = query.categoryId;
  }

  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ name: { $regex: escaped, $options: 'i' } }, { sku: { $regex: escaped, $options: 'i' } }];
  }

  // The stock status filter needs the threshold, so it is applied after the
  // threshold-based query and before pagination.
  if (query.stockStatus === 'out') {
    filter.stockQuantity = { $lte: 0 };
  }

  if (query.stockStatus === 'low') {
    filter.$expr = { $lte: ['$stockQuantity', '$lowStockThreshold'] };
    filter.stockQuantity = { $gt: 0 };
  }

  if (query.stockStatus === 'available') {
    filter.$expr = { $gt: ['$stockQuantity', '$lowStockThreshold'] };
  }

  const [items, total] = await Promise.all([
    ProductModel.find(filter)
      .sort({ name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    ProductModel.countDocuments(filter),
  ]);

  return jsonOk(
    {
      items,
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
    context.requestId,
  );
});
