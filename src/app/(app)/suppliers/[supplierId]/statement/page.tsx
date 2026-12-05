import { use } from 'react';

import StatementView from '../../../statements/statement-view';

/** Printable supplier account statement. */
export default function SupplierStatementPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = use(params);

  return (
    <StatementView
      endpoint={`/api/suppliers/${supplierId}/statement`}
      partyLabel="Supplier"
      backHref={`/suppliers/${supplierId}`}
      backListHref="/suppliers"
    />
  );
}
