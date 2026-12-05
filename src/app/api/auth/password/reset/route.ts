import { z } from 'zod';

import { resolveRequestId } from '@/server/http/error-response';
import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { passwordSchema } from '@/server/http/request-context';
import { resetPassword } from '@/server/services/auth-service';
import { ValidationError } from '@/server/errors';

/**
 * POST /api/auth/password/reset
 *
 * Consumes a single-use token, sets the new password and revokes every
 * existing session.
 */
const resetSchema = z.object({
  token: z.string().trim().min(10, 'The reset token is invalid.').max(200),
  password: passwordSchema,
});

export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);

  const body = await request.json().catch(() => null);
  const parsed = resetSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  await resetPassword(parsed.data.token, parsed.data.password);

  return jsonOk({ message: 'Your password has been updated. Please sign in again.' }, requestId);
});
