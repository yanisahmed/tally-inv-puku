import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { PurchaseModel } from '@/server/db/models/purchase.model';
import { SupplierModel } from '@/server/db/models/supplier.model';
import { PaymentModel } from '@/server/db/models/payment.model';

/**
 * Purchase detail.
 *
 * Returns the posted purchase, the supplier, the cash movement and the linked
 * returns or cancellation.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ purchaseId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { purchaseId } = await context.params;
    const parsedId = objectIdSchema.safeParse(purchaseId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested purchase was not found.');
    }

    const purchase = await PurchaseModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    }).lean();

    if (!purchase) {
      throw new NotFoundError('The requested purchase was not found.');
    }

    const supplier = await SupplierModel.findOne({
      _id: purchase.supplierId,
      businessId: requestContext.businessId,
    })
      .select('name phone')
      .lean();

    const payment = await PaymentModel.findOne({
      businessId: requestContext.businessId,
      sourceType: 'purchase_payment',
      sourceDocumentId: purchase._id,
    }).lean();

    const linkedDocuments = await PurchaseModel.find({
      businessId: requestContext.businessId,
      sourcePurchaseId: purchase._id,
    })
      .select('purchaseNumber status sourceType totalMinor businessDate reason')
      .sort({ createdAt: 1 })
      .lean();

    return jsonOk(
      {
        purchase,
        supplier,
        payment,
        linkedDocuments,
      },
      requestContext.requestId,
    );
  },
);
