'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Card } from '@/components/ui';
import { api } from '@/lib/api-client';
import { useDictionary } from '@/locales/provider';

/**
 * The "more" destination on mobile.
 *
 * It gathers the secondary destinations that do not fit in the bottom bar.
 */
export default function MorePage() {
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

  const links = [
    { href: '/purchases', label: dictionary.nav.purchases, icon: '↙' },
    { href: '/payments', label: dictionary.nav.payments, icon: '⇄' },
    { href: '/expenses', label: dictionary.nav.expenses, icon: '₮' },
    { href: '/reports', label: dictionary.nav.reports, icon: '▤' },
    { href: '/settings', label: dictionary.nav.settings, icon: '⚙' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">{dictionary.nav.more}</h1>

      <Card className="overflow-hidden p-0">
        <ul className="divide-y divide-border">
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="flex min-h-[56px] items-center gap-3 px-4 py-3 text-sm font-medium transition-colors hover:bg-surface-muted"
              >
                <span aria-hidden="true" className="w-5 text-center text-base">
                  {link.icon}
                </span>
                <span>{link.label}</span>
              </Link>
            </li>
          ))}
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
