'use client';

import { useState } from 'react';

import { Button } from '@/components/ui';
import { type Locale, useLocale } from '@/locales/provider';

/** Language switcher. The choice is persisted in a cookie for the next render. */
export function LanguageSwitcher() {
  const { locale, setLocale, dictionary } = useLocale();
  const [pending, setPending] = useState<Locale | null>(null);

  function choose(next: Locale) {
    setPending(next);
    setLocale(next);
  }

  return (
    <div
      role="group"
      aria-label={dictionary.common.language}
      className="inline-flex rounded-lg border border-border bg-surface p-0.5"
    >
      {(['en', 'bn'] as const).map((code) => {
        const active = locale === code;
        const label = code === 'en' ? 'English' : 'বাংলা';

        return (
          <Button
            key={code}
            size="sm"
            variant={active ? 'primary' : 'ghost'}
            aria-pressed={active}
            disabled={pending !== null && !active}
            onClick={() => choose(code)}
            className="h-8 min-h-8 rounded-md px-2.5 text-xs"
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}
