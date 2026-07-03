import { queueSavePrefs } from '../services/userPrefs';
import { useCallback, useEffect, useState } from 'react';

/**
 * useAccentColor — change the app's primary/accent colour (the `--color-cyan`
 * token and its derivatives) from a small preset palette.
 *
 * The chosen colour is written as inline custom properties on <html>, which
 * override the per-theme accent from `themes/{light,dark}.css`, so the accent is
 * the same in both light and dark mode. `--color-accent-soft` (tints) and
 * `--color-dark-cyan` (darker accent) are derived with `color-mix` so every
 * accent usage across the app updates from the single picked colour.
 *
 * The swap fades: the accent tokens are registered as typed custom properties
 * (`@property` in tokens.css) with a CSS `transition`, so setting a new value
 * interpolates the colour live across the whole app — including inside the
 * Settings modal — without a View Transition snapshot (which would drop the
 * modal's `backdrop-filter` blur on WebKit).
 */
export interface AccentPreset {
  id: string;
  /** Human label (used for the swatch aria-label / title). */
  label: string;
  /** CSS colour applied to `--color-cyan`. */
  value: string;
}

/** Ten preset accent colours. Vivid mid-tones that read on light and dark. */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'cyan', label: 'Cyan', value: '#22d3ee' },
  { id: 'teal', label: 'Teal', value: '#14b8a6' },
  { id: 'emerald', label: 'Emerald', value: '#10b981' },
  { id: 'green', label: 'Green', value: '#22c55e' },
  { id: 'blue', label: 'Blue', value: '#3b82f6' },
  { id: 'violet', label: 'Violet', value: '#8b5cf6' },
  { id: 'pink', label: 'Pink', value: '#ec4899' },
  { id: 'rose', label: 'Rose', value: '#f43f5e' },
  { id: 'orange', label: 'Orange', value: '#f97316' },
  { id: 'amber', label: 'Amber', value: '#f59e0b' },
];

const STORAGE_KEY = 'ui.accent';

export function readStoredAccent(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Apply (or clear) the accent custom properties on <html>. Passing `null`
 * removes the overrides so each theme falls back to its own default cyan.
 */
export function applyAccent(value: string | null): void {
  if (typeof document === 'undefined') return;
  const style = document.documentElement.style;
  if (!value) {
    style.removeProperty('--color-cyan');
    style.removeProperty('--color-accent-soft');
    style.removeProperty('--color-dark-cyan');
    return;
  }
  style.setProperty('--color-cyan', value);
  style.setProperty('--color-accent-soft', `color-mix(in srgb, ${value} 14%, transparent)`);
  style.setProperty('--color-dark-cyan', `color-mix(in srgb, ${value} 60%, #000)`);
}

export function useAccentColor(): {
  accent: string | null;
  setAccent: (value: string | null) => void;
} {
  const [accent, setAccentState] = useState<string | null>(readStoredAccent);

  // Re-apply on mount (safety net for the pre-paint inline script in index.html).
  useEffect(() => {
    applyAccent(accent);
  }, [accent]);

  const setAccent = useCallback((value: string | null) => {
    // Just set the tokens — the `transition` on the registered @property tokens
    // (tokens.css) fades the colour change across the app in the live DOM.
    applyAccent(value);
    setAccentState(value);
    try {
      if (value) window.localStorage.setItem(STORAGE_KEY, value);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable — accent still applies for this session */
    }
    queueSavePrefs();
  }, []);

  return { accent, setAccent };
}
