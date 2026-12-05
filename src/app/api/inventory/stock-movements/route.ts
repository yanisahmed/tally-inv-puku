import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { businessDateSchema, objectIdSchema, paginationQuerySchema } from '@/server/validation/schemas';
import { businessDateRange } from '@/lib/dates';
import { StockMovementModel } from '@/server/db/models/stock-movement.model';

const querySchema = paginationQuerySchema.extend({
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
  productId: objectIdSchema.optional(),
  type: z
    .enum([
      'opening',
      'purchase',
      'sale',
      'purchase_return',
      'sales_return',
      'adjustment_in',
      'adjustment_out',
      'sale_cancellation',
      'purchase_cancellation',
    ])
    .optional(),
});

/** Immutable stock movement history. */
export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  const filter: Record<string, unknown> = { businessId: context.businessId };

  if (query.productId) {
    filter.productId = query.productId;
  }

  if (query.type) {
    filter.type = query.type;
  }

  if (query.from && query.to) {
    const range = businessDateRange(query.from, query.to);
    filter.businessDate = { $gte: range.gte, $lt: range.lt };
  }

  const [items, total] = await Promise.all([
    StockMovementModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    StockMovementModel.countDocuments(filter),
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
