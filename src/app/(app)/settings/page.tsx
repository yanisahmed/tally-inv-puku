'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Card } from '@/components/ui';
import { WhatsappMessageLog } from '@/components/shared/whatsapp-message-log';
import { WhatsappSettingsPanel } from '@/components/shared/whatsapp-settings-panel';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/** Business and account settings. */
export default function SettingsPage() {
  const dictionary = useDictionary();
  const router = useRouter();

  async function signOut() {
    try {
      await api.post('/api/auth/logout');
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.settings}</h1>

      <Card className="flex flex-col gap-2 p-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">BDT</p>
        <p className="text-sm font-medium">BDT · Asia/Dhaka</p>
      </Card>

      <WhatsappSettingsPanel />

      <WhatsappMessageLog />

      <Card className="overflow-hidden p-0">
        <ul className="divide-y divide-border">
          <li>
            <Link
              href="/more"
              className="flex min-h-[56px] items-center px-4 py-3 text-sm font-medium transition-colors hover:bg-surface-muted"
            >
              {dictionary.nav.more}
            </Link>
          </li>
        </ul>
      </Card>

      <button
        type="button"
        onClick={signOut}
        className="min-h-[44px] rounded-lg border border-destructive/30 bg-destructive-soft px-4 text-sm font-medium text-destructive"
      >
        {dictionary.actions.signOut}
      </button>
    </div>
  );
}
