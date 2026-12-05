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
  paginationQuerySchema,
  paymentMethodSchema,
} from '@/server/validation/schemas';
import { parseIdempotencyKey } from '@/server/idempotency/hash';
import { beginIdempotentRequest, completeIdempotentRequest } from '@/server/idempotency/service';
import { createExpense } from '@/server/services/expense-service';
import { ExpenseModel } from '@/server/db/models/expense.model';

const ROUTE = 'POST /api/expenses';

const listQuerySchema = paginationQuerySchema.extend({
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
  category: z.string().trim().max(60).optional(),
});

const createBodySchema = z
  .object({
    businessDate: businessDateSchema.optional(),
    category: z.string().trim().min(1, 'An expense category is required.').max(60),
    amountMinor: minorAmountSchema.refine((value) => value > 0, {
      message: 'The expense amount must be greater than zero.',
    }),
    method: paymentMethodSchema,
    description: z.string().trim().min(1, 'A description is required.').max(300),
    reference: z.string().trim().max(120).nullish(),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const filter: Record<string, unknown> = { businessId: context.businessId };

  if (query.category) {
    filter['category.code'] = query.category;
  }

  const expenses = await ExpenseModel.find(filter)
    .sort({ businessDate: -1, createdAt: -1 })
    .skip((query.page - 1) * query.limit)
    .limit(query.limit)
    .lean();

  const total = await ExpenseModel.countDocuments(filter);

  return jsonOk(
    {
      items: expenses,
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

  const expense = await createExpense({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    categoryCode: body.category,
    amountMinor: body.amountMinor,
    method: body.method,
    description: body.description,
    reference: body.reference ?? null,
    idempotencyKey: key,
    requestId: context.requestId,
  });

  await completeIdempotentRequest(idempotency, 201, expense);

  return jsonCreated(expense, context.requestId);
});
