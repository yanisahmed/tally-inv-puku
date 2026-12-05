import { z } from 'zod';

import { resolveRequestId } from '@/server/http/error-response';
import { noContent, withErrorHandling } from '@/server/http/route-handler';
import { passwordSchema, requireUser } from '@/server/http/request-context';
import { changePassword } from '@/server/services/auth-service';
import { ValidationError } from '@/server/errors';

/**
 * POST /api/auth/password/change
 *
 * Changes the password of a signed-in user and revokes the existing sessions.
 */
const changeSchema = z.object({
  currentPassword: z.string().min(1, 'The current password is required.').max(200),
  newPassword: passwordSchema,
});

export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);
  const user = await requireUser(request);

  const body = await request.json().catch(() => null);
  const parsed = changeSchema.safeParse(body);

  if (!parsed.success) {
    throw new ValidationError(
      'The request contains invalid fields.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        message: issue.message,
      })),
    );
  }

  await changePassword(user.id, parsed.data.currentPassword, parsed.data.newPassword);

  return noContent(requestId);
});
