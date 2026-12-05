import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext, resolveBusinessDate } from '@/server/http/route-context';
import { businessDateSchema, objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { businessDateToUtcStart } from '@/lib/dates';
import { cancelSale } from '@/server/services/sale-service';

const bodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    reason: z.string().trim().min(1, 'A reason is required to cancel a sale.').max(300),
  })
  .strict();

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ saleId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { saleId } = await context.params;
    const body = await parseBody(request, bodySchema);

    const parsedId = objectIdSchema.safeParse(saleId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested sale was not found.');
    }

    const result = await cancelSale({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      saleId: parsedId.data,
      businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
      reason: body.reason,
      requestId: requestContext.requestId,
    });

    return jsonOk(result, requestContext.requestId);
  },
);
