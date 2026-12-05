'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';
import { useDictionary } from '@/locales/provider';

/**
 * Navigation.
 *
 * The desktop sidebar carries the full destination list; the mobile bottom bar
 * carries the five most frequent ones so a thumb can reach them.
 */

interface NavItem {
  href: string;
  labelKey: string;
  icon: string;
}

const DESKTOP_NAV: NavItem[] = [
  { href: '/dashboard', labelKey: 'nav.dashboard', icon: '◧' },
  { href: '/sales', labelKey: 'nav.sales', icon: '↗' },
  { href: '/purchases', labelKey: 'nav.purchases', icon: '↙' },
  { href: '/products', labelKey: 'nav.products', icon: '▣' },
  { href: '/customers', labelKey: 'nav.customers', icon: '☺' },
  { href: '/suppliers', labelKey: 'nav.suppliers', icon: '⛟' },
  { href: '/payments', labelKey: 'nav.payments', icon: '⇄' },
  { href: '/expenses', labelKey: 'nav.expenses', icon: '₮' },
  { href: '/reports', labelKey: 'nav.reports', icon: '▤' },
  { href: '/settings', labelKey: 'nav.settings', icon: '⚙' },
];

const MOBILE_NAV: NavItem[] = [
  { href: '/dashboard', labelKey: 'nav.home', icon: '◧' },
  { href: '/sales', labelKey: 'nav.sales', icon: '↗' },
  { href: '/products', labelKey: 'nav.stock', icon: '▣' },
  { href: '/customers', labelKey: 'nav.people', icon: '☺' },
  { href: '/more', labelKey: 'nav.more', icon: '⋯' },
];

function isActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') {
    return pathname === '/dashboard' || pathname === '/';
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav() {
  const pathname = usePathname();
  const dictionary = useDictionary();

  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {DESKTOP_NAV.map((item) => {
        const active = isActive(pathname, item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              active
                ? 'bg-primary-soft text-primary-strong'
                : 'text-muted-foreground hover:bg-surface-muted hover:text-foreground',
            )}
          >
            <span aria-hidden="true" className="w-5 text-center text-base">
              {item.icon}
            </span>
            <span>{dictionary.nav[item.labelKey.split('.')[1] as keyof typeof dictionary.nav]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  const dictionary = useDictionary();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur md:hidden"
    >
      <ul className="flex items-stretch justify-between">
        {MOBILE_NAV.map((item) => {
          const active = isActive(pathname, item.href);
          const label = dictionary.nav[item.labelKey.split('.')[1] as keyof typeof dictionary.nav];

          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                  active ? 'text-primary-strong' : 'text-muted-foreground',
                )}
              >
                <span aria-hidden="true" className="text-lg leading-none">
                  {item.icon}
                </span>
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
