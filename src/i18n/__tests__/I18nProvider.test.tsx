import { act, render, renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { I18nProvider, useI18n, useT } from '../I18nProvider';
import { en } from '../translations/en';
import { es } from '../translations/es';

/**
 * Tests for the i18n layer:
 *
 * 1. Exhaustiveness: every key in the `Translations` interface must be
 *    present in BOTH `en.ts` and `es.ts`. Because `Translations` is the
 *    canonical type, the compile-time check is built in (each locale module
 *    is typed as `Translations`), but this test re-asserts the property at
 *    runtime by walking the object structure so a refactor that loosens the
 *    type still fails.
 *
 * 2. Provider behavior: `I18nProvider` exposes the active locale, a setter,
 *    and the matching translations; `setLocale` updates the context and the
 *    document title; persisted choice survives a remount.
 *
 * 3. Hooks: `useT()` returns the active translations; `useI18n()` returns
 *    the full context; both throw outside a provider.
 */

// ---------------------------------------------------------------------------
// Exhaustiveness walker
// ---------------------------------------------------------------------------

/** Recursively walk an object and call `visit` for every leaf string. */
function walkLeaves(
  obj: unknown,
  path: string[],
  visit: (pathSegments: string[], value: string) => void,
): void {
  if (obj === null || typeof obj !== 'object') {
    if (typeof obj === 'string') {
      visit(path, obj);
    }
    return;
  }
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    walkLeaves(value, [...path, key], visit);
  }
}

/**
 * Build a set of dot-paths for every leaf string in `translations`. A path
 * is the dotted sequence of property names from the root, e.g.
 * `['scan', 'selectSource']` → `"scan.selectSource"`. Functions are skipped
 * (they're covered by the type system + the runtime walker doesn't need to
 * descend into them).
 */
function collectPaths(translations: Record<string, unknown>): Set<string> {
  const paths = new Set<string>();
  walkLeaves(translations, [], (segments, value) => {
    // Skip functions — they have a body, not a "leaf string" semantic, even
    // though typeof === 'function'. The type system already enforces their
    // shape.
    if (typeof value === 'function') return;
    paths.add(segments.join('.'));
  });
  return paths;
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function Wrapper({ children }: { children: ReactNode }) {
  return <I18nProvider>{children}</I18nProvider>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('I18nProvider', () => {
  beforeEach(() => {
    try {
      window.localStorage.removeItem('musica.locale');
    } catch {
      /* localStorage unavailable — fall through */
    }
    document.documentElement.lang = '';
    document.title = '';
  });

  afterEach(() => {
    try {
      window.localStorage.removeItem('musica.locale');
    } catch {
      /* localStorage unavailable */
    }
    document.documentElement.lang = '';
    document.title = '';
  });

  it('exposes the default English translations on first mount', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });
    expect(result.current.locale).toBe('en');
    expect(result.current.t).toBe(en);
    expect(result.current.t.nav.library).toBe('Library');
  });

  it('switches the active translations when setLocale is called', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });
    expect(result.current.locale).toBe('en');

    act(() => {
      result.current.setLocale('es');
    });

    expect(result.current.locale).toBe('es');
    expect(result.current.t.nav.library).toBe('Biblioteca');
  });

  it('persists the chosen locale in localStorage and on document.lang', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });

    act(() => {
      result.current.setLocale('es');
    });

    expect(document.documentElement.lang).toBe('es');
    expect(window.localStorage.getItem('musica.locale')).toBe('es');

    act(() => {
      result.current.setLocale('en');
    });
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('musica.locale')).toBe('en');
  });

  it('updates document.title from the active translations', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });
    expect(document.title).toBe(`${en.app.brand} — ${en.app.subtitle}`);

    act(() => {
      result.current.setLocale('es');
    });
    expect(document.title).toBe(`${es.app.brand} — ${es.app.subtitle}`);
  });

  it('restores the persisted locale on remount', () => {
    window.localStorage.setItem('musica.locale', 'es');

    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });
    expect(result.current.locale).toBe('es');
    expect(result.current.t.nav.library).toBe('Biblioteca');
  });

  it('throws when useI18n is used outside an I18nProvider', () => {
    expect(() => renderHook(() => useI18n())).toThrow(/I18nProvider/);
  });

  it('throws when useT is used outside an I18nProvider', () => {
    expect(() => renderHook(() => useT())).toThrow(/I18nProvider/);
  });

  it('useT returns just the translations table', () => {
    const { result } = renderHook(() => useT(), { wrapper: Wrapper });
    expect(result.current).toBe(en);
  });

  it('exposes the skipTransition strings added in PR-10', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: Wrapper });
    expect(result.current.t.dj.skipTransition.label).toBe('Skip transition');
    expect(result.current.t.dj.skipTransition.aria).toMatch(/skip/i);

    act(() => {
      result.current.setLocale('es');
    });
    expect(result.current.t.dj.skipTransition.label).toBe('Saltar transición');
    expect(result.current.t.dj.skipTransition.aria).toMatch(/saltar/i);
  });
});

describe('I18nProvider — exhaustiveness', () => {
  it('exposes a translation object that matches the Translations shape for every locale', () => {
    // The compile-time `Translations` type is the source of truth; this
    // test re-asserts that fact at runtime so a future refactor that drops
    // the explicit annotation still fails the suite.
    const enPaths = collectPaths(en as unknown as Record<string, unknown>);
    const esPaths = collectPaths(es as unknown as Record<string, unknown>);

    // Both locale tables must cover the same set of paths.
    expect(enPaths).toEqual(esPaths);

    // Sanity: we expect a non-trivial number of strings (sanity floor to
    // catch a refactor that accidentally empties the tables).
    expect(enPaths.size).toBeGreaterThan(40);
  });

  it('matches the expected number of namespaces so accidental drops are caught', () => {
    // The translations table is organised into a fixed set of top-level
    // namespaces. Adding or removing a namespace is a deliberate design
    // decision — this assertion pins the current set so a stray refactor
    // (e.g. moving `library` inside `nav`) is flagged here.
    const expectedNamespaces = [
      'app',
      'dj',
      'documentTitle',
      'nav',
      'navAria',
      'scan',
      'library',
      'empty',
      'player',
      'queue',
      'playlist',
      'track',
      'grid',
      'status',
      'shell',
      'visualizer',
      'language',
      'theme',
      'settings',
      'details',
      'onboarding',
    ];
    const actualNamespaces = Object.keys(en).sort();
    expect(actualNamespaces).toEqual([...expectedNamespaces].sort());
  });
});

describe('I18nProvider — LanguageSelector integration', () => {
  // Smoke test that verifies the LanguageSelector actually flips the locale
  // when used inside a real I18nProvider (the component is tested separately
  // for its DOM shape — this test asserts the contract between selector and
  // provider).
  it('renders the selector with the current locale and switches on click', async () => {
    // Import here to avoid a circular import in the test file.
    const { default: LanguageSelector } = await import(
      '../../components/common/LanguageSelector'
    );

    const { getByTestId } = render(
      <I18nProvider>
        <LanguageSelector />
      </I18nProvider>,
    );

    // PR-13: LanguageSelector now uses a custom <button> trigger + popover
    // instead of a native <select>, because WebKit refuses to style the
    // OS-level dropdown popup. The trigger shows the current locale label.
    const trigger = getByTestId('language-selector-trigger');
    expect(trigger).toHaveTextContent(/English/i);

    const user = userEvent.setup();
    await user.click(trigger);
    const esOption = getByTestId('language-selector-option-es');
    await user.click(esOption);
    expect(window.localStorage.getItem('musica.locale')).toBe('es');
  });
});
