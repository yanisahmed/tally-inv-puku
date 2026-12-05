import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext, resolveBusinessDate } from '@/server/http/route-context';
import { businessDateSchema, objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { businessDateToUtcStart } from '@/lib/dates';
import { reversePayment } from '@/server/services/payment-service';

const bodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    reason: z.string().trim().min(1, 'A reason is required to reverse a payment.').max(300),
  })
  .strict();

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ paymentId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { paymentId } = await context.params;
    const body = await parseBody(request, bodySchema);

    const parsedId = objectIdSchema.safeParse(paymentId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested payment was not found.');
    }

    const result = await reversePayment({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      paymentId: parsedId.data,
      businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
      reason: body.reason,
      requestId: requestContext.requestId,
    });

    return jsonOk(result, requestContext.requestId);
  },
);
