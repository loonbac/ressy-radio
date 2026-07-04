import { useEffect, useState } from 'react';

/**
 * Status of the deployed version relative to the bundle this SPA was built
 * with. `isNewer` is true when the server has deployed a version different
 * from `__APP_VERSION__` (an update is pending); false when the running
 * bundle IS the deployed version (fresh visit — changelog is the current
 * version's notes).
 */
export interface VersionStatus {
  version: string;
  changelog: string[];
  isNewer: boolean;
}

/**
 * Poll the server's `/version.json` and report the deployed version + its
 * changelog. Every user on the page (or entering it) picks up the status
 * within one poll: a pending update (`isNewer`) triggers the reload modal,
 * while a matching version lets the app show the "what's new" modal to
 * users who haven't seen this version's changelog yet.
 */
export function useVersionCheck(pollMs = 45000): VersionStatus | null {
  const [status, setStatus] = useState<VersionStatus | null>(null);

  useEffect(() => {
    let stopped = false;

    const check = async (): Promise<void> => {
      try {
        // Cache-bust so we always see the freshly deployed file.
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown; changelog?: unknown };
        if (stopped || typeof data.version !== 'string') return;
        const version = data.version;
        setStatus((prev) =>
          prev && prev.version === version
            ? prev
            : {
                version,
                changelog: Array.isArray(data.changelog)
                  ? data.changelog.filter((c): c is string => typeof c === 'string')
                  : [],
                isNewer: version !== __APP_VERSION__,
              },
        );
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

  return status;
}
