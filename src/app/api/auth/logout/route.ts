import { resolveRequestId } from '@/server/http/error-response';
import { noContent, withErrorHandling } from '@/server/http/route-handler';
import { clearSessionCookie, readSessionTokenFromHeader } from '@/server/auth/session-cookie';
import { revokeSession } from '@/server/services/auth-service';

/**
 * POST /api/auth/logout
 *
 * Revokes the server-side session and clears the cookie. Logging out twice is
 * safe and still returns 204.
 */
export const POST = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);
  const token = readSessionTokenFromHeader(request.headers.get('cookie'));

  if (token) {
    await revokeSession(token);
  }

  const response = noContent(requestId);
  clearSessionCookie(response);

  return response;
});
