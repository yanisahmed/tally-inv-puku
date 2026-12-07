import { z } from 'zod';

import { jsonOk, noContent, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, phoneSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { CustomerModel } from '@/server/db/models/customer.model';
import {
  archiveCustomer,
  restoreCustomer,
  updateCustomer,
} from '@/server/services/customer-service';

const updateBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Customer name is required.').max(160).optional(),
    phone: phoneSchema.optional(),
    address: z.string().trim().max(240).nullish(),
    notes: z.string().trim().max(500).nullish(),
    isArchived: z.boolean().optional(),
  })
  .strict();

/**
 * Customer detail.
 *
 * The balances come from the maintained projection, which is written in the
 * same transaction as every posting.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ customerId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { customerId } = await context.params;
    const parsedId = objectIdSchema.safeParse(customerId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested customer was not found.');
    }

    const customer = await CustomerModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    }).lean();

    if (!customer) {
      throw new NotFoundError('The requested customer was not found.');
    }

    return jsonOk(
      {
        id: String(customer._id),
        name: customer.name,
        phone: customer.phone,
        address: customer.address,
        notes: customer.notes,
        openingBalanceMinor: customer.openingBalanceMinor,
        totalBilledMinor: customer.totalBilledMinor,
        totalPaidMinor: customer.totalPaidMinor,
        outstandingBalanceMinor: customer.outstandingBalanceMinor,
        isArchived: customer.isArchived,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
      },
      requestContext.requestId,
    );
  },
);

/**
 * Update the details of a customer.
 *
 * The opening balance and the balance projection are never changed here: they
 * only move through a sale, a payment or a return.
 */
export const PATCH = withErrorHandling(
  async (request: Request, context: { params: Promise<{ customerId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { customerId } = await context.params;
    const parsedId = objectIdSchema.safeParse(customerId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested customer was not found.');
    }

    const body = await parseBody(request, updateBodySchema);

    // An archived customer is restored rather than edited, so the two
    // operations never happen in the same request.
    if (body.isArchived === false) {
      await restoreCustomer(
        requestContext.businessId,
        parsedId.data,
        requestContext.userId,
        requestContext.requestId,
      );
    }

    const customer = await updateCustomer({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      customerId: parsedId.data,
      name: body.name,
      phone: body.phone,
      address: body.address === undefined ? undefined : body.address ?? null,
      notes: body.notes === undefined ? undefined : body.notes ?? null,
      requestId: requestContext.requestId,
    });

    return jsonOk(customer, requestContext.requestId);
  },
);

/**
 * Archive a customer.
 *
 * The customer is archived rather than deleted so that past sales and payments
 * keep referring to them. It can be restored later.
 */
export const DELETE = withErrorHandling(
  async (request: Request, context: { params: Promise<{ customerId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { customerId } = await context.params;
    const parsedId = objectIdSchema.safeParse(customerId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested customer was not found.');
    }

    await archiveCustomer(
      requestContext.businessId,
      parsedId.data,
      requestContext.userId,
      requestContext.requestId,
    );

    return noContent(requestContext.requestId);
  },
);
