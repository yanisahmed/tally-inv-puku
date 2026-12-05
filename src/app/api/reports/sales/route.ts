import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { businessDateSchema } from '@/server/validation/schemas';
import { ValidationError } from '@/server/errors';
import { buildSalesReport } from '@/server/services/report-service';

/**
 * Report endpoints.
 *
 * Every report covers a date range and carries its calculation assumptions so
 * the figures cannot be misread.
 */

const querySchema = z.object({
  from: businessDateSchema,
  to: businessDateSchema,
});

/** Resolve and validate the date range shared by every report. */
async function resolveRange(request: Request): Promise<{
  businessId: string;
  requestId: string;
  from: string;
  to: string;
}> {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  if (query.from > query.to) {
    throw new ValidationError('The start date must not be after the end date.', [
      { field: 'from', message: 'The start date must not be after the end date.' },
    ]);
  }

  return {
    businessId: context.businessId,
    requestId: context.requestId,
    from: query.from,
    to: query.to,
  };
}

export const GET = withErrorHandling(async (request: Request) => {
  const { businessId, requestId, from, to } = await resolveRange(request);
  const report = await buildSalesReport(businessId, from, to);

  return jsonOk(report, requestId);
});
