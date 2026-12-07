import { z } from 'zod';

import { jsonOk, noContent, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { CategoryModel } from '@/server/db/models/category.model';
import { ProductModel } from '@/server/db/models/product.model';
import {
  archiveCategory,
  restoreCategory,
  updateCategory,
} from '@/server/services/category-service';

const updateBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Category name is required.').max(80).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();

/**
 * Category detail.
 *
 * The product count is included so the list and the detail agree on how many
 * products a category holds.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ categoryId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { categoryId } = await context.params;
    const parsedId = objectIdSchema.safeParse(categoryId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested category was not found.');
    }

    const category = await CategoryModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    }).lean<{ _id: unknown; name: string; slug: string; status: 'active' | 'archived' } | null>();

    if (!category) {
      throw new NotFoundError('The requested category was not found.');
    }

    const productCount = await ProductModel.countDocuments({
      businessId: requestContext.businessId,
      categoryId: parsedId.data,
    });

    return jsonOk(
      {
        id: String(category._id),
        name: category.name,
        slug: category.slug,
        status: category.status,
        productCount,
      },
      requestContext.requestId,
    );
  },
);

/**
 * Update a category.
 *
 * An archived category is restored rather than renamed in the same request, so
 * the two operations never happen together.
 */
export const PATCH = withErrorHandling(
  async (request: Request, context: { params: Promise<{ categoryId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { categoryId } = await context.params;
    const parsedId = objectIdSchema.safeParse(categoryId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested category was not found.');
    }

    const body = await parseBody(request, updateBodySchema);

    if (body.status === 'active') {
      await restoreCategory(
        requestContext.businessId,
        parsedId.data,
        requestContext.userId,
        requestContext.requestId,
      );
    }

    const category = await updateCategory({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      categoryId: parsedId.data,
      name: body.name,
      requestId: requestContext.requestId,
    });

    return jsonOk(category, requestContext.requestId);
  },
);

/**
 * Archive a category.
 *
 * The category is archived rather than deleted so that past products keep
 * referring to it. It can be restored later.
 */
export const DELETE = withErrorHandling(
  async (request: Request, context: { params: Promise<{ categoryId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { categoryId } = await context.params;
    const parsedId = objectIdSchema.safeParse(categoryId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested category was not found.');
    }

    await archiveCategory(
      requestContext.businessId,
      parsedId.data,
      requestContext.userId,
      requestContext.requestId,
    );

    return noContent(requestContext.requestId);
  },
);
