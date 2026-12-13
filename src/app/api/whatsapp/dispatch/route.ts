import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { resolveRequestId } from '@/server/http/error-response';
import { getServerEnv } from '@/server/env';
import { UnauthorizedError, ValidationError } from '@/server/errors';
import { dispatchQueuedMessages } from '@/server/services/whatsapp-dispatcher-service';

/**
 * Drain the WhatsApp outbox.
 *
 * This route is called by a scheduler, not by the app. It is authorised with a
 * shared secret, because there is no signed-in merchant to ask.
 */

const bodySchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    businessId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

/**
 * Check the shared secret.
 *
 * Vercel sends the cron secret as a bearer token, so the deployment can use
 * the same variable name for both the scheduler and this route.
 */
function authorize(request: Request): void {
  const env = getServerEnv();
  const secret = env.WHATSAPP_DISPATCH_SECRET || env.CRON_SECRET;

  if (secret === '') {
    throw new ValidationError(
      'The outbox dispatcher is not configured, so it cannot be called.',
    );
  }

  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (provided.length !== secret.length || provided !== secret) {
    throw new UnauthorizedError('The dispatcher secret is not valid.');
  }
}

export const POST = withErrorHandling(async (request: Request) => {
  authorize(request);

  const requestId = resolveRequestId(request.headers);

  const raw = await request.json().catch(() => ({}) as unknown);
  const parsed = bodySchema.safeParse(raw ?? {});

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  const result = await dispatchQueuedMessages(parsed.data);

  return jsonOk(result, requestId);
});
