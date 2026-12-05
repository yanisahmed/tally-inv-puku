import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import { SaleModel } from '@/server/db/models/sale.model';
import { CustomerModel } from '@/server/db/models/customer.model';
import { PaymentModel } from '@/server/db/models/payment.model';

/**
 * Sale detail.
 *
 * Returns the posted sale, the customer, the cash movement and the linked
 * returns or cancellation so the receipt screen can show the full history.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ saleId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { saleId } = await context.params;
    const parsedId = objectIdSchema.safeParse(saleId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested sale was not found.');
    }

    const sale = await SaleModel.findOne({
      _id: parsedId.data,
      businessId: requestContext.businessId,
    }).lean();

    if (!sale) {
      throw new NotFoundError('The requested sale was not found.');
    }

    const customer = sale.customerId
      ? await CustomerModel.findOne({
          _id: sale.customerId,
          businessId: requestContext.businessId,
        })
          .select('name phone')
          .lean()
      : null;

    const payment = await PaymentModel.findOne({
      businessId: requestContext.businessId,
      sourceType: 'sale_payment',
      sourceDocumentId: sale._id,
    }).lean();

    // Returns and the cancellation are the documents that point back at this
    // sale, so the receipt can explain what was reversed.
    const linkedDocuments = await SaleModel.find({
      businessId: requestContext.businessId,
      sourceSaleId: sale._id,
    })
      .select('saleNumber status sourceType totalMinor businessDate reason')
      .sort({ createdAt: 1 })
      .lean();

    return jsonOk(
      {
        sale,
        customer,
        payment,
        linkedDocuments,
      },
      requestContext.requestId,
    );
  },
);
