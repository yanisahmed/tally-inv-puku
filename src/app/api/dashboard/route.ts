import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { currentBusinessDate } from '@/lib/dates';
import { buildDashboard } from '@/server/services/dashboard-service';

const querySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a valid YYYY-MM-DD date.')
    .optional(),
});

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  const dashboard = await buildDashboard(context.businessId, query.date ?? currentBusinessDate());

  return jsonOk(dashboard, context.requestId);
});
