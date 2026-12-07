import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AppShell } from '@/components/layout/app-shell';
import { BusinessMembershipModel } from '@/server/db/models/membership.model';
import { BusinessModel } from '@/server/db/models/business.model';
import { resolveSession } from '@/server/services/auth-service';
import { readSessionToken } from '@/server/auth/session-cookie';

/**
 * The signed-in application shell.
 *
 * The business context is resolved from the session and the membership, so a
 * user can never reach another business's screens.
 *
 * The session lookup reads the current time to check whether the session has
 * expired, and the current time is not a value that can be prerendered. It is
 * therefore resolved inside a Suspense boundary so it is rendered per request.
 */
async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const token = await readSessionToken();

  if (!token) {
    redirect('/login');
  }

  const user = await resolveSession(token);

  if (!user) {
    redirect('/login');
  }

  const membership = await BusinessMembershipModel.findOne({ userId: user.id, status: 'active' })
    .sort({ createdAt: 1 })
    .lean<{ businessId: unknown } | null>();

  if (!membership) {
    redirect('/login');
  }

  const business = await BusinessModel.findById(membership.businessId)
    .lean<{ name: string } | null>();

  return (
    <AppShell businessName={business?.name ?? 'Business'} userName={user.name}>
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
