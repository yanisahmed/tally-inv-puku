import { use } from 'react';

import StatementView from '../../../statements/statement-view';
import { defaultStatementPeriod } from '@/server/dates/statement-period';

/** Printable supplier account statement. */
export default function SupplierStatementPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = use(params);

  // The default period is resolved on the server so the client tree never has
  // to read the clock, which cannot be prerendered.
  const period = defaultStatementPeriod();

  return (
    <StatementView
      endpoint={`/api/suppliers/${supplierId}/statement`}
      partyLabel="Supplier"
      backHref={`/suppliers/${supplierId}`}
      backListHref="/suppliers"
      initialFrom={period.from}
      initialTo={period.to}
    />
  );
}
