import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, paginationQuerySchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { getSupplierLedger } from '@/server/services/supplier-service';

const querySchema = paginationQuerySchema.extend({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a valid YYYY-MM-DD date.')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a valid YYYY-MM-DD date.')
    .optional(),
});

export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ supplierId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { supplierId } = await context.params;
    const query = parseQuery(request, querySchema);

    const parsedId = objectIdSchema.safeParse(supplierId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested supplier was not found.');
    }

    const ledger = await getSupplierLedger(requestContext.businessId, parsedId.data, {
      page: query.page,
      limit: query.limit,
      from: query.from,
      to: query.to,
    });

    return jsonOk(ledger, requestContext.requestId);
  },
);
