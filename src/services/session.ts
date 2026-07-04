/**
 * session — the web (Discord) session, fetched from `/auth/me` and cached at
 * module level so UI surfaces (Settings, uploads…) render instantly instead
 * of waiting a round-trip every time they mount. `main.tsx` primes the cache
 * at boot; consumers read `getCachedSession()` synchronously and refresh via
 * `fetchSession()` in an effect.
 */

export interface SessionUser {
  id: string;
  name: string;
  isAdmin: boolean;
}

/** `undefined` = never fetched; `null` = fetched, no session. */
let cached: SessionUser | null | undefined;

/** The last known session without a network round-trip. */
export function getCachedSession(): SessionUser | null | undefined {
  return cached;
}

/** Fetch (and cache) the current session; `null` when signed out / offline. */
export async function fetchSession(): Promise<SessionUser | null> {
  try {
    const r = await fetch('/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) {
      cached = null;
      return null;
    }
    const d = (await r.json()) as { id?: string; name?: string; isAdmin?: boolean };
    cached =
      typeof d.name === 'string'
        ? { id: d.id ?? '', name: d.name, isAdmin: d.isAdmin === true }
        : null;
  } catch {
    // Offline / no auth server: keep whatever we knew; report signed-out.
    cached = cached ?? null;
  }
  return cached;
}
