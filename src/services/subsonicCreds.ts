/**
 * subsonicCreds — client for `/api/subsonic-creds`, the per-user mobile
 * (Subsonic) credentials configured from Settings.
 *
 * The username is COMPOSED server-side: `<discord-prefix>@<chosen-suffix>`.
 * The password is stored encrypted on the server and is NEVER returned by
 * the API — forgot it → set a new one (empty `suffix` keeps the username).
 */

export interface SubsonicCreds {
  configured: boolean;
  /** Fixed Discord-derived part shown before the `@` in the setup UI. */
  prefix?: string;
  /** Full composed login (`prefix@suffix`) when configured. */
  username?: string;
}

export type SaveResult = { ok: true; username: string } | { ok: false; error: string };

/** Module-level cache: `undefined` = never fetched, `null` = endpoint
 * unavailable. Lets Settings render the last known state instantly. */
let cached: SubsonicCreds | null | undefined;

/** Last fetched credentials without a network round-trip. */
export function getCachedSubsonicCreds(): SubsonicCreds | null | undefined {
  return cached;
}

/** Test-only: clear the module cache so specs start from a cold state. */
export function resetSubsonicCredsCache(): void {
  cached = undefined;
}

/** The current user's mobile credentials, or `null` when unavailable
 * (no session, or the server doesn't support the endpoint). */
export async function fetchSubsonicCreds(): Promise<SubsonicCreds | null> {
  try {
    const r = await fetch('/api/subsonic-creds', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    // An unknown /api path falls through to the SPA (HTML 200) on older
    // servers — require a JSON content type before trusting the body.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('application/json')) {
      cached = null;
      return null;
    }
    const d = (await r.json()) as SubsonicCreds;
    cached = typeof d.configured === 'boolean' ? d : null;
    return cached;
  } catch {
    return cached ?? null;
  }
}

/**
 * Save credentials. `suffix` chooses/renames the part after the `@`; pass an
 * empty string to only change the password of the existing credential.
 */
export async function saveSubsonicCreds(suffix: string, password: string): Promise<SaveResult> {
  try {
    const r = await fetch('/api/subsonic-creds', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ suffix, password }),
    });
    if (r.ok) {
      const d = (await r.json()) as { username?: string };
      const username = d.username ?? cached?.username ?? '';
      cached = { configured: true, prefix: cached?.prefix ?? '', username };
      return { ok: true, username };
    }
    const text = await r.text();
    return { ok: false, error: text || `HTTP ${r.status}` };
  } catch {
    return { ok: false, error: 'Sin conexión con el servidor' };
  }
}

/** Remove credentials (revokes mobile access). Resolves to success. */
export async function deleteSubsonicCreds(): Promise<boolean> {
  try {
    const r = await fetch('/api/subsonic-creds', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (r.ok) cached = { configured: false, prefix: cached?.prefix ?? '' };
    return r.ok;
  } catch {
    return false;
  }
}
