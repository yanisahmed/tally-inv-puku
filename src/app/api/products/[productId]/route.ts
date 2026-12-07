import { z } from 'zod';

import { jsonOk, noContent, withErrorHandling } from '@/server/http/route-handler';
import {
  parseBody,
  parseQuery,
  requireBusinessContext,
} from '@/server/http/route-context';
import {
  objectIdSchema,
  paginationQuerySchema,
  productUnitSchema,
} from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { ProductModel } from '@/server/db/models/product.model';
import { StockMovementModel } from '@/server/db/models/stock-movement.model';
import { archiveProduct, restoreProduct, updateProduct } from '@/server/services/product-service';

const updateBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required.').max(160).optional(),
    barcode: z.string().trim().max(60).nullish(),
    categoryId: objectIdSchema.nullish(),
    unit: productUnitSchema.optional(),
    purchaseCostMinor: z.number().int().nonnegative().optional(),
    sellingPriceMinor: z.number().int().nonnegative().optional(),
    lowStockThreshold: z.coerce.number().nonnegative('The low-stock threshold cannot be negative.').optional(),
    isArchived: z.boolean().optional(),
  })
  .strict();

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
      .populate<{ categoryId: { _id: unknown; name: string } | null }>('categoryId', '_id name')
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

/**
 * Update the details of a product.
 *
 * Stock and its value are never changed here: the stock only moves through a
 * stock adjustment so the history stays complete.
 */
export const PATCH = withErrorHandling(
  async (request: Request, context: { params: Promise<{ productId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { productId } = await context.params;
    const parsedId = objectIdSchema.safeParse(productId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested product was not found.');
    }

    const body = await parseBody(request, updateBodySchema);

    // An archived product is restored rather than edited, so the two
    // operations never happen in the same request.
    if (body.isArchived === false) {
      await restoreProduct(requestContext.businessId, parsedId.data, requestContext.userId, requestContext.requestId);
    }

    const product = await updateProduct({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      productId: parsedId.data,
      name: body.name,
      barcode: body.barcode === undefined ? undefined : body.barcode ?? null,
      categoryId: body.categoryId === undefined ? undefined : body.categoryId ?? null,
      unit: body.unit,
      purchaseCostMinor: body.purchaseCostMinor,
      sellingPriceMinor: body.sellingPriceMinor,
      lowStockThreshold: body.lowStockThreshold,
      requestId: requestContext.requestId,
    });

    return jsonOk(product, requestContext.requestId);
  },
);

/**
 * Archive a product.
 *
 * The product is archived rather than deleted so that past sales and
 * purchases keep referring to it. It can be restored later.
 */
export const DELETE = withErrorHandling(
  async (request: Request, context: { params: Promise<{ productId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { productId } = await context.params;
    const parsedId = objectIdSchema.safeParse(productId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested product was not found.');
    }

    await archiveProduct(
      requestContext.businessId,
      parsedId.data,
      requestContext.userId,
      requestContext.requestId,
    );

    return noContent(requestContext.requestId);
  },
);
