import { z } from 'zod';

import { businessDateToUtcStart } from '@/lib/dates';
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
} from '@/server/validation/schemas';
import { parseIdempotencyKey } from '@/server/idempotency/hash';
import { beginIdempotentRequest, completeIdempotentRequest } from '@/server/idempotency/service';
import { createPayment } from '@/server/services/payment-service';
import { PaymentModel } from '@/server/db/models/payment.model';

const ROUTE = 'POST /api/payments';

const listQuerySchema = paginationQuerySchema.extend({
  direction: z.enum(['inbound', 'outbound']).optional(),
  counterpartyType: z.enum(['customer', 'supplier']).optional(),
  counterpartyId: objectIdSchema.optional(),
  method: paymentMethodSchema.optional(),
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
});

const createBodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    counterpartyType: z.enum(['customer', 'supplier']),
    customerId: objectIdSchema.nullish(),
    supplierId: objectIdSchema.nullish(),
    amountMinor: minorAmountSchema.refine((value) => value > 0, {
      message: 'The payment amount must be greater than zero.',
    }),
    method: paymentMethodSchema,
    reference: z.string().trim().max(120).nullish(),
    notes: noteSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.counterpartyType === 'customer' ? Boolean(value.customerId) : Boolean(value.supplierId),
    { message: 'Select the customer or supplier this payment belongs to.' },
  );

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const filter: Record<string, unknown> = { businessId: context.businessId };

  if (query.direction) {
    filter.direction = query.direction;
  }

  if (query.counterpartyType) {
    filter.counterpartyType = query.counterpartyType;
  }

  if (query.counterpartyId) {
    if (query.counterpartyType === 'supplier') {
      filter.supplierId = query.counterpartyId;
    } else {
      filter.customerId = query.counterpartyId;
    }
  }

  if (query.method) {
    filter.method = query.method;
  }

  const payments = await PaymentModel.find(filter)
    .sort({ businessDate: -1, createdAt: -1 })
    .skip((query.page - 1) * query.limit)
    .limit(query.limit)
    .lean();

  const total = await PaymentModel.countDocuments(filter);

  return jsonOk(
    {
      items: payments,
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

  const payment = await createPayment({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    counterpartyType: body.counterpartyType,
    customerId: body.customerId ?? null,
    supplierId: body.supplierId ?? null,
    amountMinor: body.amountMinor,
    method: body.method,
    reference: body.reference ?? null,
    notes: body.notes ?? null,
    idempotencyKey: key,
    requestId: context.requestId,
  });

  await completeIdempotentRequest(idempotency, 201, payment);

  return jsonCreated(payment, context.requestId);
});
