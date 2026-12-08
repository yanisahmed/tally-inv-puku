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
import { createSale } from '@/server/services/sale-service';
import { SaleModel } from '@/server/db/models/sale.model';

const ROUTE = 'POST /api/sales';

const listQuerySchema = paginationQuerySchema.extend({
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
  customerId: objectIdSchema.optional(),
  paymentStatus: z.enum(['cash', 'partial', 'credit']).optional(),
});

const lineSchema = z
  .object({
    productId: objectIdSchema,
    quantity: quantitySchema,
    unitPriceMinor: minorAmountSchema,
    discountMinor: minorAmountSchema.default(0),
  })
  .strict();

const createBodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    customerId: objectIdSchema.nullish(),
    // The name of a walk-in customer. Ignored when a customer record is used.
    customerName: z.string().trim().min(1, 'The customer name is required.').max(160).nullish(),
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

  if (query.customerId) {
    filter.customerId = query.customerId;
  }

  if (query.paymentStatus) {
    filter.paymentMode = query.paymentStatus;
  }

  const sales = await SaleModel.find(filter)
    .sort({ businessDate: -1, createdAt: -1 })
    .skip((query.page - 1) * query.limit)
    .limit(query.limit)
    .lean();

  const total = await SaleModel.countDocuments(filter);

  return jsonOk(
    {
      items: sales,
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

  const sale = await createSale({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    customerId: body.customerId ?? null,
    customerName: body.customerName ?? null,
    paymentMode: body.paymentMode,
    paymentMethod: body.paymentMethod ?? null,
    paidMinor: body.paidMinor,
    notes: body.notes ?? null,
    lines: body.lines,
    idempotencyKey: key,
    requestId: context.requestId,
  });

  await completeIdempotentRequest(idempotency, 201, sale);

  return jsonCreated(sale, context.requestId);
});
