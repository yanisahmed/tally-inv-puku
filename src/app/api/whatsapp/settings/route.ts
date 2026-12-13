import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseBody, requireBusinessContext } from '@/server/http/route-context';
import { getWhatsappSettings, updateWhatsappSettings } from '@/server/services/whatsapp-notification-service';
import { getWhatsappProvider } from '@/server/whatsapp/provider';

/**
 * The WhatsApp settings of the business.
 *
 * The settings are read and written per business, so one merchant's choice
 * never affects another.
 */

const settingsBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    locale: z.enum(['en', 'bn']).optional(),
    notifyOnSale: z.boolean().optional(),
    notifyOnPurchase: z.boolean().optional(),
    notifyOnWelcome: z.boolean().optional(),
    notifyOnPayment: z.boolean().optional(),
    notifyOnEveryActivity: z.boolean().optional(),
  })
  .strict();

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const settings = await getWhatsappSettings(context.businessId);

  // The provider status is shown so a merchant can tell whether the messages
  // can actually leave the application.
  const provider = getWhatsappProvider();

  return jsonOk(
    { ...settings, providerConfigured: provider.isConfigured(), providerName: provider.name },
    context.requestId,
  );
});

export const PATCH = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const body = await parseBody(request, settingsBodySchema);

  const settings = await updateWhatsappSettings(context.businessId, body);

  return jsonOk(settings, context.requestId);
});
