import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Bengali, Plus_Jakarta_Sans } from 'next/font/google';
import { cookies } from 'next/headers';
import { Suspense } from 'react';

import { LocaleProvider, type Locale } from '@/locales/provider';

import './globals.css';

const appSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-app-sans',
  display: 'swap',
});

// A bundled Bangla web font with a reliable system fallback.
const bengaliSans = Noto_Sans_Bengali({
  subsets: ['bengali'],
  variable: '--font-bengali',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'TallyKhata Ledger',
    template: '%s | TallyKhata Ledger',
  },
  description:
    'Business ledger and inventory for small Bangladeshi merchants. Track sales, purchases, stock, customer dues and supplier balances.',
  applicationName: 'TallyKhata Ledger',
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#0f766e',
};

/** Read the persisted locale from the cookie set by the language switcher. */
async function readInitialLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get('app_locale')?.value;

  return value === 'bn' ? 'bn' : 'en';
}

/**
 * The locale comes from a cookie, so it is resolved inside a Suspense
 * boundary. This keeps the shell prerenderable while the locale streams in.
 */
async function LocaleShell({ children }: { children: React.ReactNode }) {
  const locale = await readInitialLocale();

  return (
    <LocaleProvider initialLocale={locale}>
      <div lang={locale}>{children}</div>
    </LocaleProvider>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${appSans.variable} ${bengaliSans.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased">
        <Suspense fallback={<div className="min-h-screen" />}>
          <LocaleShell>{children}</LocaleShell>
        </Suspense>
      </body>
    </html>
  );
}
