import { z } from 'zod';

import { jsonOk, noContent, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema, phoneSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { SupplierModel } from '@/server/db/models/supplier.model';
import {
  archiveSupplier,
  restoreSupplier,
  updateSupplier,
} from '@/server/services/supplier-service';

const updateBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Supplier name is required.').max(160).optional(),
    phone: phoneSchema.optional(),
    address: z.string().trim().max(240).nullish(),
    notes: z.string().trim().max(500).nullish(),
    isArchived: z.boolean().optional(),
  })
  .strict();

/**
 * Supplier detail.
 *
 * The balances come from the maintained projection, which is written in the
 * same transaction as every posting.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ supplierId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { supplierId } = await context.params;
    const parsedId = objectIdSchema.safeParse(supplierId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested supplier was not found.');
    }

    const supplier = await SupplierModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    }).lean();

    if (!supplier) {
      throw new NotFoundError('The requested supplier was not found.');
    }

    return jsonOk(
      {
        id: String(supplier._id),
        name: supplier.name,
        phone: supplier.phone,
        address: supplier.address,
        notes: supplier.notes,
        openingBalanceMinor: supplier.openingBalanceMinor,
        totalPurchasedMinor: supplier.totalPurchasedMinor,
        totalPaidMinor: supplier.totalPaidMinor,
        outstandingBalanceMinor: supplier.outstandingBalanceMinor,
        isArchived: supplier.isArchived,
        createdAt: supplier.createdAt,
        updatedAt: supplier.updatedAt,
      },
      requestContext.requestId,
    );
  },
);

/**
 * Update the details of a supplier.
 *
 * The opening payable and the balance projection are never changed here: they
 * only move through a purchase, a payment or a return.
 */
export const PATCH = withErrorHandling(
  async (request: Request, context: { params: Promise<{ supplierId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { supplierId } = await context.params;
    const parsedId = objectIdSchema.safeParse(supplierId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested supplier was not found.');
    }

    const body = await parseBody(request, updateBodySchema);

    // An archived supplier is restored rather than edited, so the two
    // operations never happen in the same request.
    if (body.isArchived === false) {
      await restoreSupplier(
        requestContext.businessId,
        parsedId.data,
        requestContext.userId,
        requestContext.requestId,
      );
    }

    const supplier = await updateSupplier({
      businessId: requestContext.businessId,
      createdBy: requestContext.userId,
      supplierId: parsedId.data,
      name: body.name,
      phone: body.phone,
      address: body.address === undefined ? undefined : body.address ?? null,
      notes: body.notes === undefined ? undefined : body.notes ?? null,
      requestId: requestContext.requestId,
    });

    return jsonOk(supplier, requestContext.requestId);
  },
);

/**
 * Archive a supplier.
 *
 * The supplier is archived rather than deleted so that past purchases and
 * payments keep referring to them. It can be restored later.
 */
export const DELETE = withErrorHandling(
  async (request: Request, context: { params: Promise<{ supplierId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { supplierId } = await context.params;
    const parsedId = objectIdSchema.safeParse(supplierId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested supplier was not found.');
    }

    await archiveSupplier(
      requestContext.businessId,
      parsedId.data,
      requestContext.userId,
      requestContext.requestId,
    );

    return noContent(requestContext.requestId);
  },
);
