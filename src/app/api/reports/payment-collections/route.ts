import { z } from 'zod';

import { jsonOk, withErrorHandling } from '@/server/http/route-handler';
import { parseQuery, requireBusinessContext } from '@/server/http/route-context';
import { businessDateSchema } from '@/server/validation/schemas';
import { ValidationError } from '@/server/errors';
import { buildPaymentCollectionsReport } from '@/server/services/report-service';

const querySchema = z.object({
  from: businessDateSchema,
  to: businessDateSchema,
});

export const GET = withErrorHandling(async (request: Request) => {
  const context = await requireBusinessContext(request);
  const query = parseQuery(request, querySchema);

  if (query.from > query.to) {
    throw new ValidationError('The start date must not be after the end date.', [
      { field: 'from', message: 'The start date must not be after the end date.' },
    ]);
  }

  const report = await buildPaymentCollectionsReport(context.businessId, query.from, query.to);

  return jsonOk(report, context.requestId);
});
