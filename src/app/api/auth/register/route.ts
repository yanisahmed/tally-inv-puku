import { z } from 'zod';

import { resolveRequestId } from '@/server/http/error-response';
import { jsonCreated, withErrorHandling } from '@/server/http/route-handler';
import { emailSchema, passwordSchema } from '@/server/http/request-context';
import { registerUser } from '@/server/services/auth-service';
import { setSessionCookie } from '@/server/auth/session-cookie';
import { ValidationError } from '@/server/errors';

/**
 * POST /api/auth/register
 *
 * Creates the user, the business, the owner membership and the first session
 * in a single transaction.
 */

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(120),
  email: emailSchema,
  password: passwordSchema,
  business: z.object({
    name: z.string().trim().min(1, 'Business name is required.').max(160),
    phone: z.string().trim().min(6, 'Phone number is required.').max(20),
    address: z.string().trim().max(200).optional().nullable(),
  }),
});

export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);

  const body = await request.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  const result = await registerUser(parsed.data);

  const response = jsonCreated({ user: result.user, business: result.business }, requestId);
  setSessionCookie(response, result.sessionToken);

  return response;
});
