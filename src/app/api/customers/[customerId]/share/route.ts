import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { objectIdSchema } from '@/server/validation/schemas';
import { NotFoundError } from '@/server/errors';
import {
  assertStatementRange,
  defaultStatementRange,
  shareAccountStatement,
} from '@/server/services/account-statement-service';
import type { BusinessDate } from '@/lib/dates';

/**
 * Share the account activity of a customer by WhatsApp.
 *
 * The merchant asks for this by hand, so the message is queued even when the
 * automatic notifications are switched off.
 */

const querySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
});

export const POST = withErrorHandling(
  async (request: Request, context: { params: Promise<{ customerId: string }> }) => {
    const requestContext = await requireBusinessContext(request);
    const { customerId } = await context.params;
    const query = parseQuery(request, querySchema);

    const parsedId = objectIdSchema.safeParse(customerId);

    if (!parsedId.success) {
      throw new NotFoundError('The requested customer was not found.');
    }

    const fallback = defaultStatementRange(new Date());
    const from = (query.from ?? fallback.from) as BusinessDate;
    const to = (query.to ?? fallback.to) as BusinessDate;

    assertStatementRange(from, to);

    const result = await shareAccountStatement({
      businessId: requestContext.businessId,
      counterpartyType: 'customer',
      counterpartyId: parsedId.data,
      from,
      to,
    });

    return jsonOk(result, requestContext.requestId);
  },
);
