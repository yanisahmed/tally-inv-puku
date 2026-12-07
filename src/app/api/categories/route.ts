import { z } from 'zod';

import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { paginationQuerySchema } from '@/server/validation/schemas';
import { createCategory, listCategories } from '@/server/services/category-service';

const listQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['active', 'archived', 'all']).default('active'),
  search: z.string().trim().max(120).optional(),
});

const createBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Category name is required.').max(80),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const result = await listCategories({
    businessId: context.businessId,
    status: query.status,
    search: query.search,
  });

  return jsonOk(result, context.requestId);
});

export const POST = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, createBodySchema);

  const category = await createCategory({
    businessId: context.businessId,
    createdBy: context.userId,
    name: body.name,
    requestId: context.requestId,
  });

  return jsonCreated(category, context.requestId);
});
