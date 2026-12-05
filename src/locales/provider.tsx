'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { en, type Dictionary } from './en';
import { bn } from './bn';

/**
 * Localisation.
 *
 * The dictionary is a plain typed object rather than a string key map, so the
 * Bangla file is checked against the English one at build time.
 */

export type Locale = 'en' | 'bn';

const DICTIONARIES: Record<Locale, Dictionary> = { en, bn };

const LOCALE_COOKIE = 'app_locale';

interface LocaleContextValue {
  locale: Locale;
  dictionary: Dictionary;
  setLocale: (locale: Locale) => void;
  /** Translate a key path such as `nav.sales`. */
  t: (key: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({
  children,
  initialLocale = 'en',
}: {
  children: ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}`;
    document.documentElement.lang = next;
  }, []);

  const dictionary = DICTIONARIES[locale];

  const t = useCallback(
    (key: string) => {
      const parts = key.split('.');
      let current: unknown = dictionary;

      for (const part of parts) {
        if (typeof current !== 'object' || current === null) {
          return key;
        }

        current = (current as Record<string, unknown>)[part];
      }

      return typeof current === 'string' ? current : key;
    },
    [dictionary],
  );

  const value = useMemo(
    () => ({ locale, dictionary, setLocale, t }),
    [locale, dictionary, setLocale, t],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/** Read the active locale and dictionary. */
export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);

  if (!context) {
    throw new Error('useLocale must be used inside a LocaleProvider.');
  }

  return context;
}

/** Read the dictionary without the setter. */
export function useDictionary(): Dictionary {
  return useLocale().dictionary;
}
