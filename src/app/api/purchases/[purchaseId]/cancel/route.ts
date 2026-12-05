import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext, resolveBusinessDate } from '@/server/http/route-context';
import { businessDateSchema, objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { businessDateToUtcStart } from '@/lib/dates';
import { cancelPurchase } from '@/server/services/purchase-service';

const bodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    reason: z.string().trim().min(1, 'A reason is required to cancel a purchase.').max(300),
  })
  .strict();

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ purchaseId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { purchaseId } = await context.params;
    const body = await parseBody(request, bodySchema);

    const parsedId = objectIdSchema.safeParse(purchaseId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested purchase was not found.');
    }

    const result = await cancelPurchase({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      purchaseId: parsedId.data,
      businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
      reason: body.reason,
      requestId: requestContext.requestId,
    });

    return jsonOk(result, requestContext.requestId);
  },
);
