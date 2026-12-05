import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { paginationQuerySchema } from '@/server/validation/schemas';
import { ProductModel } from '@/server/db/models/product.model';

const querySchema = paginationQuerySchema;

/**
 * Low-stock report.
 *
 * A product is low when its stock projection has fallen to or below its
 * threshold. Out-of-stock items are included and carry their own marker.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  const filter: Record<string, unknown> = {
    businessId: context.businessId,
    isArchived: false,
    $expr: { $lte: ['$stockQuantity', '$lowStockThreshold'] },
  };

  const [items, total] = await Promise.all([
    ProductModel.find(filter)
      .sort({ stockQuantity: 1, name: 1 })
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
