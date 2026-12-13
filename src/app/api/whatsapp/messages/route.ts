import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { paginationQuerySchema } from '@/server/validation/schemas';
import { listWhatsappMessages } from '@/server/services/whatsapp-notification-service';

/**
 * The WhatsApp message log.
 *
 * The log is scoped to the business of the session, so a merchant only ever
 * sees the messages sent for their own shop.
 */

const listQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['queued', 'sent', 'delivered', 'failed', 'skipped', 'all']).default('all'),
  kind: z
    .enum(['sale_receipt', 'purchase_receipt', 'welcome', 'payment_receipt', 'account_statement'])
    .optional(),
});

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, listQuerySchema);

  const result = await listWhatsappMessages({
    businessId: context.businessId,
    page: query.page,
    limit: query.limit,
    status: query.status,
    kind: query.kind,
  });

  return jsonOk(result, context.requestId);
});
