import { z } from 'zod';

import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import {
  idempotencyContext,
  parseBody,
  readIdempotencyKey,
  requireBusinessContext,
  resolveBusinessDate,
} from '@/server/http/route-context';
import { businessDateSchema, objectIdSchema, quantitySchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { businessDateToUtcStart } from '@/lib/dates';
import { parseIdempotencyKey } from '@/server/idempotency/hash';
import { beginIdempotentRequest, completeIdempotentRequest } from '@/server/idempotency/service';
import { returnSaleItems } from '@/server/services/sale-service';

const ROUTE = 'POST /api/sales/:saleId/returns';

const bodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    reason: z.string().trim().min(1, 'A reason is required to return items.').max(300),
    lines: z
      .array(
        z
          .object({
            saleLineId: z.string().trim().min(1),
            quantity: quantitySchema,
          })
          .strict(),
      )
      .min(1, 'Select at least one item to return.'),
  })
  .strict();

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ saleId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { saleId } = await context.params;
    const body = await parseBody(request, bodySchema);
    const key = parseIdempotencyKey(readIdempotencyKey(request));

    const parsedId = objectIdSchema.safeParse(saleId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested sale was not found.');
    }

    const idempotency = idempotencyContext(requestContext, ROUTE, key);
    const replay = await beginIdempotentRequest<unknown>(idempotency, body);

    if (replay) {
      return jsonOk(replay.body, requestContext.requestId, replay.status);
    }

    const result = await returnSaleItems({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      saleId: parsedId.data,
      businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
      reason: body.reason,
      lines: body.lines,
      idempotencyKey: key,
      requestId: requestContext.requestId,
    });

    await completeIdempotentRequest(idempotency, 201, result);

    return jsonCreated(result, requestContext.requestId);
  },
);
