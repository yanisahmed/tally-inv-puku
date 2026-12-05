import { use } from 'react';

import StatementView from '../../../statements/statement-view';

/** Printable customer account statement. */
export default function CustomerStatementPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = use(params);

  return (
    <StatementView
      endpoint={`/api/customers/${customerId}/statement`}
      partyLabel="Customer"
      backHref={`/customers/${customerId}`}
      backListHref="/customers"
    />
  );
}
