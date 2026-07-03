import type { ReactElement, ReactNode } from 'react';
import {
  render,
  renderHook,
  type RenderHookOptions,
  type RenderHookResult,
  type RenderOptions,
  type RenderResult,
} from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nProvider';

/**
 * `renderWithI18n` — test render helper that wraps the supplied UI in an
 * `<I18nProvider>` with the locale forced to `'en'`.
 *
 * Components throughout the app call `useT()` (and therefore `useI18n()`),
 * so every component-level test must render through this helper. The default
 * locale is `'en'` because every existing assertion is written in English;
 * a future i18n test suite can wrap its own provider with `locale="es"`.
 *
 * The wrapper also clears any leftover `localStorage.locale` key before
 * rendering so tests don't inherit a previous run's preference.
 *
 * Usage:
 * ```ts
 * import { renderWithI18n } from '../../test/I18nTestProvider';
 * const { getByText } = renderWithI18n(<MyComponent />);
 * ```
 */
export interface I18nRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  locale?: 'en' | 'es';
}

function I18nWrapper({ children }: { children: ReactNode }) {
  return <I18nProvider>{children}</I18nProvider>;
}

export function renderWithI18n(
  ui: ReactElement,
  options: I18nRenderOptions = {},
): RenderResult {
  // Reset the persisted locale so tests start in a known state. We catch
  // because localStorage may be unavailable in some jsdom configurations.
  try {
    window.localStorage?.removeItem('musica.locale');
  } catch {
    /* localStorage unavailable — fall through */
  }

  return render(ui, { wrapper: I18nWrapper, ...options });
}

/**
 * `renderHookWithI18n` — `renderHook` variant wrapped with `<I18nProvider>`.
 *
 * Use this for hook tests where the hook reads translations (e.g.
 * `useAppController`). Mirrors `renderWithI18n`'s provider-injection pattern.
 */
export function renderHookWithI18n<TResult, TProps>(
  callback: (props: TProps) => TResult,
  options: RenderHookOptions<TProps> = {},
): RenderHookResult<TResult, TProps> {
  try {
    window.localStorage?.removeItem('musica.locale');
  } catch {
    /* localStorage unavailable — fall through */
  }

  return renderHook(callback, { wrapper: I18nWrapper, ...options });
}

export { render } from '@testing-library/react';
