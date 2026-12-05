import { z } from 'zod';

import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import {
  idempotencyContext,
  parseBody,
  readIdempotencyKey,
  requireBusinessContext,
  resolveBusinessDate,
} from '@/server/http/route-context';
import { businessDateSchema, noteSchema, objectIdSchema, quantitySchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { businessDateToUtcStart } from '@/lib/dates';
import { parseIdempotencyKey } from '@/server/idempotency/hash';
import { beginIdempotentRequest, completeIdempotentRequest } from '@/server/idempotency/service';
import { adjustStock } from '@/server/services/product-service';

const ROUTE = 'POST /api/products/:productId/adjustments';

const bodySchema = z
  .object({
    direction: z.enum(['in', 'out']),
    quantity: quantitySchema,
    reason: z.string().trim().min(1, 'A reason is required for a stock adjustment.').max(200),
    notes: noteSchema,
    businessDate: businessDateSchema.optional(),
  })
  .strict();

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ productId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { productId } = await context.params;
    const body = await parseBody(request, bodySchema);
    const key = parseIdempotencyKey(readIdempotencyKey(request));

    const parsedId = objectIdSchema.safeParse(productId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested product was not found.');
    }

    const idempotency = idempotencyContext(requestContext, ROUTE, key);
    const replay = await beginIdempotentRequest<unknown>(idempotency, body);

    if (replay) {
      return jsonOk(replay.body, requestContext.requestId, replay.status);
    }

    const result = await adjustStock({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      productId: parsedId.data,
      direction: body.direction,
      quantity: body.quantity,
      reason: body.reason,
      notes: body.notes ?? null,
      businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
      idempotencyKey: key,
      requestId: requestContext.requestId,
    });

    await completeIdempotentRequest(idempotency, 201, result);

    return jsonCreated(result, requestContext.requestId);
  },
);
