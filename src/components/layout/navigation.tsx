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
 *
 * "Products" is a group: it holds the product list and the category list, so a
 * merchant can move between them without going back to the sidebar.
 */

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

/** A group of related destinations shown under one heading. */
interface NavGroup {
  href: string;
  label: string;
  icon: string;
  children: { href: string; label: string }[];
}

const DESKTOP_NAV: (NavItem | NavGroup)[] = [
  { href: '/dashboard', label: 'dashboard', icon: '◧' },
  { href: '/sales', label: 'sales', icon: '↗' },
  { href: '/purchases', label: 'purchases', icon: '↙' },
  {
    href: '/products',
    label: 'products',
    icon: '▣',
    children: [
      { href: '/products', label: 'products' },
      { href: '/categories', label: 'categories' },
    ],
  },
  { href: '/customers', label: 'customers', icon: '☺' },
  { href: '/suppliers', label: 'suppliers', icon: '⛟' },
  { href: '/payments', label: 'payments', icon: '⇄' },
  { href: '/expenses', label: 'expenses', icon: '₮' },
  { href: '/reports', label: 'reports', icon: '▤' },
  { href: '/settings', label: 'settings', icon: '⚙' },
];

const MOBILE_NAV: NavItem[] = [
  { href: '/dashboard', label: 'home', icon: '◧' },
  { href: '/sales', label: 'sales', icon: '↗' },
  { href: '/products', label: 'stock', icon: '▣' },
  { href: '/customers', label: 'people', icon: '☺' },
  { href: '/more', label: 'more', icon: '⋯' },
];

function isActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') {
    return pathname === '/dashboard' || pathname === '/';
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

function isGroup(item: NavItem | NavGroup): item is NavGroup {
  return 'children' in item;
}

export function SidebarNav() {
  const pathname = usePathname();
  const dictionary = useDictionary();

  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {DESKTOP_NAV.map((item) => {
        if (isGroup(item)) {
          return (
            <div key={item.href} className="flex flex-col">
              <span
                aria-hidden="true"
                className="flex items-center gap-3 px-3 py-2 text-sm font-semibold text-foreground"
              >
                <span className="w-5 text-center text-base">{item.icon}</span>
                <span>{dictionary.nav[item.label as keyof typeof dictionary.nav]}</span>
              </span>

              <ul className="mb-1 ml-4 flex flex-col gap-0.5 border-l border-border pl-3">
                {item.children.map((child) => {
                  const active = isActive(pathname, child.href);

                  return (
                    <li key={child.href}>
                      <Link
                        href={child.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center rounded-md px-3 py-2 text-sm font-medium transition-colors',
                          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                          active
                            ? 'bg-primary-soft text-primary-strong'
                            : 'text-muted-foreground hover:bg-surface-muted hover:text-foreground',
                        )}
                      >
                        {dictionary.nav[child.label as keyof typeof dictionary.nav]}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        }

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
            <span>{dictionary.nav[item.label as keyof typeof dictionary.nav]}</span>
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
          const label = dictionary.nav[item.label as keyof typeof dictionary.nav];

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
