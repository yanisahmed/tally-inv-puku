import { z } from 'zod';

import { businessDateToUtcStart } from '@/lib/dates';
import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, parseQuery, requireBusinessContext, resolveBusinessDate } from '@/server/http/route-context';
import {
  businessDateSchema,
  minorAmountSchema,
  noteSchema,
  objectIdSchema,
  paginationQuerySchema,
  phoneSchema,
  productUnitSchema,
  quantitySchema,
} from '@/server/validation/schemas';
import { createProduct, listProducts } from '@/server/services/product-service';

const listQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  categoryId: objectIdSchema.optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  stockStatus: z.enum(['low', 'out', 'available']).optional(),
  sort: z.enum(['name', 'stock', 'price', 'updatedAt']).default('name'),
});

const createBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required.').max(160),
    // A SKU is optional; a product may be saved without one.
    sku: z.string().trim().max(60).optional().default(''),
    barcode: z.string().trim().max(60).nullish(),
    categoryId: objectIdSchema.nullish(),
    unit: productUnitSchema,
    purchaseCostMinor: minorAmountSchema,
    sellingPriceMinor: minorAmountSchema,
    lowStockThreshold: z.coerce.number().nonnegative('The low-stock threshold cannot be negative.').optional(),
    // A product may start with no stock at all, so an absent opening stock is
    // accepted as well as an empty one.
    openingStock: quantitySchema.nullish(),
    businessDate: businessDateSchema.optional(),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const result = await listProducts({
    businessId: context.businessId,
    page: query.page,
    limit: query.limit,
    search: query.search,
    categoryId: query.categoryId,
    status: query.status,
    stockStatus: query.stockStatus,
    sort: query.sort,
  });

  return jsonOk(result, context.requestId);
});

export const POST = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, createBodySchema);

  const product = await createProduct({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    name: body.name,
    sku: body.sku,
    barcode: body.barcode ?? null,
    categoryId: body.categoryId ?? null,
    unit: body.unit,
    purchaseCostMinor: body.purchaseCostMinor,
    sellingPriceMinor: body.sellingPriceMinor,
    lowStockThreshold: body.lowStockThreshold,
    openingStock: body.openingStock ?? null,
    requestId: context.requestId,
  });

  return jsonCreated(product, context.requestId);
});

// Referenced so the schemas stay in the import graph even when a field is optional.
void phoneSchema;
void noteSchema;
