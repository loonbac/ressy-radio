import { queueSavePrefs } from '../services/userPrefs';
import { useCallback, useEffect, useState } from 'react';

/**
 * useTheme — light/dark palette toggle.
 *
 * The active theme is expressed as the `dark` class on <html> (present = dark,
 * absent = light). Colour tokens live in `src/styles/themes/{light,dark}.css`;
 * this hook only flips the class, persists the choice, and animates the swap.
 *
 * The switch is wrapped in `document.startViewTransition(...)` so the clip-path
 * wipe in `themes/transition.css` plays; browsers without the View Transitions
 * API just swap instantly.
 *
 * Default is `dark` (the app's original look). A tiny inline script in
 * `index.html` applies the persisted class before first paint to avoid a flash;
 * the mount effect here re-applies it as a safety net (tests, SSR-less previews).
 */
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'ui.theme';

export function readStoredTheme(): Theme {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    /* storage unavailable */
  }
  return 'dark';
}

function applyThemeClass(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
}

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);

  // Keep the <html> class in sync (covers the case where the pre-paint inline
  // script didn't run — e.g. in unit tests).
  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';

    const commit = (): void => {
      applyThemeClass(next);
      setTheme(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage unavailable — theme still applies for this session */
      }
      queueSavePrefs();
    };

    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => unknown;
    };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(commit);
    } else {
      commit();
    }
  }, [theme]);

  return { theme, toggleTheme };
}
