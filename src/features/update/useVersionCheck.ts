import { useEffect, useState } from 'react';

/**
 * Info about a newer deployed version than the one this SPA was built with.
 */
export interface UpdateInfo {
  version: string;
  changelog: string[];
}

/**
 * Poll the server's `/version.json` and report when a newer version has been
 * deployed than the one baked into this bundle (`__APP_VERSION__`). Every user
 * on the page (or entering it) picks up the new version within one poll, which
 * the app uses to show the update modal and reload to apply the update.
 */
export function useVersionCheck(pollMs = 45000): UpdateInfo | null {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    let stopped = false;

    const check = async (): Promise<void> => {
      try {
        // Cache-bust so we always see the freshly deployed file.
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown; changelog?: unknown };
        if (
          !stopped &&
          typeof data.version === 'string' &&
          data.version !== __APP_VERSION__
        ) {
          setUpdate({
            version: data.version,
            changelog: Array.isArray(data.changelog)
              ? data.changelog.filter((c): c is string => typeof c === 'string')
              : [],
          });
        }
      } catch {
        /* offline / not deployed — ignore, try again next tick */
      }
    };

    void check();
    const id = window.setInterval(() => void check(), pollMs);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [pollMs]);

  return update;
}
