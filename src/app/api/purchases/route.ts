import { z } from 'zod';

import { businessDateToUtcEnd, businessDateToUtcStart } from '@/lib/dates';
import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import {
  idempotencyContext,
  parseBody,
  parseQuery,
  readIdempotencyKey,
  requireBusinessContext,
  resolveBusinessDate,
} from '@/server/http/route-context';
import {
  businessDateSchema,
  minorAmountSchema,
  noteSchema,
  objectIdSchema,
  paginationQuerySchema,
  paymentMethodSchema,
  paymentModeSchema,
  quantitySchema,
} from '@/server/validation/schemas';
import { parseIdempotencyKey } from '@/server/idempotency/hash';
import { beginIdempotentRequest, completeIdempotentRequest } from '@/server/idempotency/service';
import { createPurchase } from '@/server/services/purchase-service';
import { PurchaseModel } from '@/server/db/models/purchase.model';

const ROUTE = 'POST /api/purchases';

const listQuerySchema = paginationQuerySchema.extend({
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
  supplierId: objectIdSchema.optional(),
  paymentStatus: z.enum(['cash', 'partial', 'credit']).optional(),
});

const lineSchema = z
  .object({
    productId: objectIdSchema,
    quantity: quantitySchema,
    unitCostMinor: minorAmountSchema,
    discountMinor: minorAmountSchema.default(0),
  })
  .strict();

const createBodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    supplierId: objectIdSchema,
    paymentMode: paymentModeSchema,
    paymentMethod: paymentMethodSchema.nullish(),
    paidMinor: minorAmountSchema.default(0),
    notes: noteSchema,
    lines: z.array(lineSchema).min(1, 'At least one product is required.'),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const filter: Record<string, unknown> = { businessId: context.businessId };

  if (query.from || query.to) {
    const range: Record<string, Date> = {};

    if (query.from) {
      range.$gte = businessDateToUtcStart(query.from);
    }

    if (query.to) {
      range.$lt = businessDateToUtcEnd(query.to);
    }

    filter.businessDate = range;
  }

  if (query.supplierId) {
    filter.supplierId = query.supplierId;
  }

  if (query.paymentStatus) {
    filter.paymentMode = query.paymentStatus;
  }

  const purchases = await PurchaseModel.find(filter)
    .sort({ businessDate: -1, createdAt: -1 })
    .skip((query.page - 1) * query.limit)
    .limit(query.limit)
    .lean();

  const total = await PurchaseModel.countDocuments(filter);

  return jsonOk(
    {
      items: purchases,
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
    context.requestId,
  );
});

export const POST = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, createBodySchema);
  const key = parseIdempotencyKey(readIdempotencyKey(request));

  const idempotency = idempotencyContext(context, ROUTE, key);
  const replay = await beginIdempotentRequest<unknown>(idempotency, body);

  if (replay) {
    return jsonOk(replay.body, context.requestId, replay.status);
  }

  const purchase = await createPurchase({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    supplierId: body.supplierId,
    paymentMode: body.paymentMode,
    paymentMethod: body.paymentMethod ?? null,
    paidMinor: body.paidMinor,
    notes: body.notes ?? null,
    lines: body.lines,
    idempotencyKey: key,
    requestId: context.requestId,
  });

  await completeIdempotentRequest(idempotency, 201, purchase);

  return jsonCreated(purchase, context.requestId);
});
