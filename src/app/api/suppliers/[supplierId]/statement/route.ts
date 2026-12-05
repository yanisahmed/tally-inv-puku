import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { getSupplierStatement } from '@/server/services/supplier-service';

const querySchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a valid YYYY-MM-DD date.'),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a valid YYYY-MM-DD date.'),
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

    if (query.from > query.to) {
      throw new NotFoundError('The start date must not be after the end date.');
    }

    const statement = await getSupplierStatement(
      requestContext.businessId,
      parsedId.data,
      query.from,
      query.to,
    );

    return jsonOk(statement, requestContext.requestId);
  },
);
