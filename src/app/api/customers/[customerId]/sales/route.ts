import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, paginationQuerySchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { getCustomerSaleActivity } from '@/server/services/customer-service';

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

/**
 * Every sale made to a customer, whatever the payment mode.
 *
 * The ledger carries only what the customer still owes, so a cash sale is
 * missing from it. This list keeps the full history of the account.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ customerId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { customerId } = await context.params;
    const query = parseQuery(request, querySchema);

    const parsedId = objectIdSchema.safeParse(customerId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested customer was not found.');
    }

    const result = await getCustomerSaleActivity(requestContext.businessId, parsedId.data, {
      page: query.page,
      limit: query.limit,
      from: query.from,
      to: query.to,
    });

    return jsonOk(result, requestContext.requestId);
  },
);
