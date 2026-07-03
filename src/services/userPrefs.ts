/**
 * userPrefs — per-user config synced to the server (SQLite, keyed by Discord id).
 *
 * The client keeps all preferences in `localStorage` (Auto-DJ, crossfade,
 * normalizer, volume/mute, interface zoom, theme, accent). This module mirrors
 * those keys to the server so a user's config follows them across devices and
 * reloads instead of living in a single browser.
 *
 * Flow:
 *   * `hydratePrefsFromServer()` runs in `main.tsx` BEFORE the app (and its
 *     stores) are imported, seeding `localStorage` from the server so every
 *     store/hook initialises from the user's saved values.
 *   * `queueSavePrefs()` is called from each setter after it writes its key;
 *     it debounces a `PUT /api/prefs` with the full snapshot.
 *
 * IMPORTANT: this module must not import the stores — it has to be safe to load
 * before them (it only touches `fetch` + `localStorage`).
 */

/** Every localStorage key that represents user config we sync to the server. */
export const PREF_KEYS = [
  'ui.zoom',
  'ui.theme',
  'ui.accent',
  'player.volume',
  'player.muted',
  'player.normalize',
  'player.crossfade',
  'player.repeat',
  'dj.autoDj',
  'dj.crossfade',
] as const;

/** Seed localStorage from the server's saved blob. Safe/no-op on any failure. */
export async function hydratePrefsFromServer(): Promise<void> {
  let data: Record<string, unknown>;
  try {
    const res = await fetch('/api/prefs', { credentials: 'same-origin' });
    if (!res.ok) return;
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    return; // offline / not authenticated — fall back to local values
  }
  for (const key of PREF_KEYS) {
    const value = data[key];
    if (typeof value === 'string') {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        /* storage unavailable — keep the in-memory session value */
      }
    }
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Debounced push of the current localStorage prefs snapshot to the server. */
export function queueSavePrefs(): void {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (typeof fetch !== 'function' || typeof window === 'undefined') return;
    const blob: Record<string, string> = {};
    for (const key of PREF_KEYS) {
      let value: string | null = null;
      try {
        value = window.localStorage.getItem(key);
      } catch {
        /* ignore */
      }
      if (value !== null) blob[key] = value;
    }
    try {
      void fetch('/api/prefs', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(blob),
      }).catch(() => {
        /* best-effort — the value is still in localStorage for this session */
      });
    } catch {
      /* fetch unavailable (tests) — ignore */
    }
  }, 800);
}
