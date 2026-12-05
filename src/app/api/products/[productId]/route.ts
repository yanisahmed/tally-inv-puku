import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, paginationQuerySchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { ProductModel } from '@/server/db/models/product.model';
import { StockMovementModel } from '@/server/db/models/stock-movement.model';

/**
 * Product detail.
 *
 * Returns the product with its current stock projection and the most recent
 * stock movements. The movement list is the authoritative history.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ productId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { productId } = await context.params;
    const query = parseQuery(request, paginationQuerySchema);
    const parsedId = objectIdSchema.safeParse(productId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested product was not found.');
    }

    const product = await ProductModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    })
      .populate<{ categoryId: { _id: unknown; name: string } | null }>('categoryId', 'name')
      .lean();

    if (!product) {
      throw new NotFoundError('The requested product was not found.');
    }

    const movementFilter = {
      businessId: requestContext.businessId,
      productId: parsedId.data,
    };

    const [movements, total] = await Promise.all([
      StockMovementModel.find(movementFilter)
        .sort({ createdAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      StockMovementModel.countDocuments(movementFilter),
    ]);

    return jsonOk(
      {
        product,
        movements,
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
      requestContext.requestId,
    );
  },
);
