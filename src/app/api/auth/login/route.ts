import { z } from 'zod';

import { resolveRequestId } from '@/server/http/error-response';
import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { emailSchema } from '@/server/http/request-context';
import { loginUser } from '@/server/services/auth-service';
import { setSessionCookie } from '@/server/auth/session-cookie';
import { ValidationError } from '@/server/errors';

/**
 * POST /api/auth/login
 *
 * Sets the session cookie. The error message never reveals whether the email
 * exists.
 */

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(200),
});

export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  const result = await loginUser(parsed.data.email, parsed.data.password);

  const response = jsonOk(
    { user: result.user, businesses: result.businesses, activeBusinessId: result.activeBusinessId },
    requestId,
  );
  setSessionCookie(response, result.sessionToken);

  return response;
});
