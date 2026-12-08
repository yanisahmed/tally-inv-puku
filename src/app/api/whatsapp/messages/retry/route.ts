import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext } from '@/server/http/route-context';
import { retryWhatsappMessage } from '@/server/services/whatsapp-notification-service';

/**
 * Retry a message that could not be delivered.
 *
 * The message is looked up within the business of the session, so a merchant
 * can never retry a message belonging to another shop.
 */

const retryBodySchema = z
  .object({
    messageId: z.string().trim().min(1, 'A message is required.').max(64),
  })
  .strict();

export const POST = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, retryBodySchema);

  const result = await retryWhatsappMessage(context.businessId, body.messageId);

  return jsonOk(result, context.requestId);
});
