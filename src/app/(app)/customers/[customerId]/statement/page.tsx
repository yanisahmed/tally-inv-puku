import StatementView from '../../../statements/statement-view';
import { defaultStatementPeriod } from '@/server/dates/statement-period';

/** Printable customer account statement. */
export default async function CustomerStatementPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;

  // The default period is resolved on the server so the client tree never has
  // to read the clock, which cannot be prerendered.
  const period = await defaultStatementPeriod();

  return (
    <StatementView
      endpoint={`/api/customers/${customerId}/statement`}
      partyLabel="Customer"
      backHref={`/customers/${customerId}`}
      backListHref="/customers"
      initialFrom={period.from}
      initialTo={period.to}
    />
  );
}
