import { z } from 'zod';

import { resolveRequestId } from '@/server/http/error-response';
import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { emailSchema } from '@/server/http/request-context';
import { createPasswordResetToken } from '@/server/services/auth-service';
import { buildPasswordResetEmail, sendEmail } from '@/server/auth/email';
import { env } from '@/server/env';
import { ValidationError } from '@/server/errors';

/**
 * POST /api/auth/password/forgot
 *
 * Always returns the same generic message, whether or not the account exists.
 */
const forgotSchema = z.object({ email: emailSchema });

export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);

  const body = await request.json().catch(() => null);
  const parsed = forgotSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  const { token } = await createPasswordResetToken(parsed.data.email);

  if (token) {
    const resetUrl = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail(buildPasswordResetEmail(parsed.data.email, resetUrl));
  }

  return jsonOk(
    { message: 'If an account exists for that email, a password reset link has been sent.' },
    requestId,
    202,
  );
});
