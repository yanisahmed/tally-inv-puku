import { resolveRequestId } from '@/server/http/error-response';
import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { requireUser } from '@/server/http/request-context';
import { BusinessMembershipModel } from '@/server/db/models/membership.model';

/**
 * GET /api/auth/me
 *
 * Returns the signed-in user, their memberships and the active business.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const requestId = resolveRequestId(request.headers);
  const user = await requireUser(request);

  const memberships = await BusinessMembershipModel.find({ userId: user.id, status: 'active' })
    .populate<{ businessId: { _id: unknown; name: string; currency: string; timezone: string } }>(
      'businessId',
      'name currency timezone',
    )
    .lean<Array<{ businessId: { _id: unknown; name: string; currency: string; timezone: string }; role: string }>>();

  const businesses = memberships.map((membership) => ({
    id: String(membership.businessId._id),
    name: membership.businessId.name,
    currency: membership.businessId.currency,
    timezone: membership.businessId.timezone,
    role: membership.role,
  }));

  return jsonOk({ user, businesses, activeBusinessId: businesses[0]?.id ?? null }, requestId);
});
