import { z } from 'zod';

import { businessDateToUtcStart } from '@/lib/dates';
import { jsonCreated, jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, parseQuery, requireBusinessContext, resolveBusinessDate } from '@/server/http/route-context';
import {
  businessDateSchema,
  minorAmountSchema,
  noteSchema,
  paginationQuerySchema,
  phoneSchema,
} from '@/server/validation/schemas';
import { createCustomer, listCustomers } from '@/server/services/customer-service';

const listQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  outstandingStatus: z.enum(['has_due', 'settled']).optional(),
  status: z.enum(['active', 'archived', 'all']).optional(),
  sort: z.enum(['name', 'balance', 'updatedAt']).default('name'),
});

const createBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Customer name is required.').max(160),
    phone: phoneSchema,
    locale: z.enum(['en', 'bn']).nullish(),
    address: z.string().trim().max(240).nullish(),
    notes: noteSchema,
    openingBalanceMinor: minorAmountSchema.default(0),
    businessDate: businessDateSchema.optional(),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const result = await listCustomers({
    businessId: context.businessId,
    page: query.page,
    limit: query.limit,
    search: query.search,
    outstandingStatus: query.outstandingStatus,
    sort: query.sort,
    status: query.status,
  });

  return jsonOk(result, context.requestId);
});

export const POST = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, createBodySchema);

  const customer = await createCustomer({
    businessId: context.businessId,
    createdBy: context.userId,
    businessDate: businessDateToUtcStart(resolveBusinessDate(body.businessDate)),
    name: body.name,
    phone: body.phone,
    locale: body.locale ?? null,
    address: body.address ?? null,
    notes: body.notes ?? null,
    openingBalanceMinor: body.openingBalanceMinor,
    requestId: context.requestId,
  });

  return jsonCreated(customer, context.requestId);
});
