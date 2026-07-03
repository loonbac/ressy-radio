import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './translations/en';
import { es } from './translations/es';
import type { Translations } from './translations/types';

/**
 * Locales shipped by the app. The union is closed (`'en' | 'es'`) — adding a
 * new locale means extending the union, providing a translations module, and
 * adding the entry to `TRANSLATIONS`. TypeScript will flag any consumer that
 * branches on a non-existent locale.
 */
export type Locale = 'en' | 'es';

/** localStorage key for the persisted locale preference. */
export const LOCALE_STORAGE_KEY = 'musica.locale';

/** Default locale used when no persisted or browser preference can be detected. */
export const DEFAULT_LOCALE: Locale = 'en';

/**
 * Map of locale → translations table. The `Record<Locale, Translations>` shape
 * is what makes the provider exhaustive — a missing entry is a compile error,
 * not a runtime fallback.
 */
export const TRANSLATIONS: Record<Locale, Translations> = { en, es };

export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue | null>(null);

/**
 * Pick the initial locale in priority order:
 * 1. Persisted preference in `localStorage` (only if it parses to a valid
 *    `Locale`; corrupt / foreign values fall through).
 * 2. Browser language (`navigator.language`), matched on the ISO 639-1 two-
 *    letter prefix. Anything other than `'es'` falls back to the default.
 * 3. `DEFAULT_LOCALE` (`'en'`).
 *
 * SSR-safe: every browser-API access is guarded by `typeof window`.
 */
export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;

  try {
    const stored = window.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'es') return stored;
  } catch {
    // localStorage can throw in private mode — fall through to browser lang.
  }

  const browser = window.navigator?.language?.toLowerCase().slice(0, 2);
  if (browser === 'es') return 'es';
  return DEFAULT_LOCALE;
}

export interface I18nProviderProps {
  children: ReactNode;
}

/**
 * `I18nProvider` — the single source of truth for the active locale.
 *
 * Mounted once in `src/main.tsx`, wraps `<App />`. Exposes the current locale
 * plus a setter (so the `LanguageSelector` can flip languages) and the active
 * translations table.
 *
 * Side-effects on locale change:
 * - `document.documentElement.lang` is updated so screen readers announce the
 *   new language and CSS `:lang()` selectors (when added) match correctly.
 * - `localStorage` is updated so the choice survives page reloads.
 * - `document.title` is rebuilt from the active translations.
 */
export function I18nProvider({ children }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  // Persist the locale + sync DOM attributes (lang, title) on every change.
  // The effect intentionally does NOT touch the SSR-no-window branch — the
  // title/lang writes are guarded individually so the provider is safe to
  // import from a Node-only environment (tests, future SSR).
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      const t = TRANSLATIONS[locale];
      document.title = `${t.app.brand} — ${t.app.subtitle}`;
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
      } catch {
        // Private-mode / disabled storage: best-effort, no throw.
      }
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t: TRANSLATIONS[locale] }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * `useI18n` — primary hook for components that need to read or write the
 * locale. Throws when called outside of an `<I18nProvider>` so a missing
 * provider surfaces immediately rather than as silent undefined behavior.
 */
export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside <I18nProvider>');
  }
  return ctx;
}

/**
 * `useT` — convenience hook that returns just the translations table. Use
 * this when a component only reads strings and never switches the locale.
 */
export function useT(): Translations {
  return useI18n().t;
}
