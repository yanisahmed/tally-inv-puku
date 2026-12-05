'use client';

import Link from 'next/link';

import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { BottomNav, SidebarNav } from '@/components/layout/navigation';
import { useDictionary } from '@/locales/provider';

/**
 * Application shell.
 *
 * Desktop shows a fixed sidebar and a top bar. Mobile shows the top bar and a
 * bottom navigation bar; content is padded so the bar never covers a control.
 */

export function AppShell({
  businessName,
  userName,
  children,
}: {
  businessName: string;
  userName: string;
  children: React.ReactNode;
}) {
  const dictionary = useDictionary();

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface md:flex md:flex-col">
        <div className="flex flex-col gap-1 border-b border-border p-4">
          <p className="text-sm font-semibold tracking-tight">{dictionary.appName}</p>
          <p className="truncate text-xs text-muted-foreground">{businessName}</p>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <SidebarNav />
        </div>
        <div className="border-t border-border p-3 text-xs text-muted-foreground">{userName}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold md:hidden">{businessName}</p>
            <p className="hidden text-xs text-muted-foreground md:block">{dictionary.tagline}</p>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <Link
              href="/sales/new"
              className="hidden h-9 items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-strong md:inline-flex"
            >
              {dictionary.actions.newSale}
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 pb-24 pt-4 md:px-6 md:pb-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
