import type { ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import styles from './AppShell.module.css';
import '../styles/layout.css';

/**
 * AppShell — the top-level CSS-grid layout that hosts every persistent
 * surface of the LOON rice desktop.
 *
 * Four named grid areas, declared in `src/styles/layout.css`:
 *
 *   ┌──────────────┬──────────────────────────┬──────────────┐
 *   │  sidebar     │  main                    │  queue       │
 *   │  (16rem)     │  (1fr)                   │  (≤22rem)    │
 *   ├──────────────┴──────────────────────────┴──────────────┤
 *   │  player                                            │
 *   │  (var(--shell-player-height))                       │
 *   └────────────────────────────────────────────────────┘
 *
 * Each area is a slot for a child React node. The component is purely
 * structural — it owns no state, runs no callbacks, and imposes no
 * styling on its children (every area's children render their own CSS
 * Module classes). The queue area auto-hides when `queue` is `null`
 * (matching the design's "Queue panel can be hidden" wording) so the
 * main column expands to fill the freed horizontal space.
 *
 * Narrow-viewport collapses (≤64rem hides queue, ≤40rem hides sidebar)
 * live in `layout.css` so the cascade order is explicit and reviewable.
 */
export interface AppShellProps {
  /** Left rail — NavigationSidebar. */
  sidebar: ReactNode;
  /** Center column — MainWorkspace. */
  main: ReactNode;
  /** Right panel — QueuePanel. Pass `null` when the queue is hidden. */
  queue: ReactNode;
  /** Bottom bar — NowPlayingBar. */
  player: ReactNode;
}

function cx(...parts: Array<string | false | undefined | null>): string {
  return parts.filter(Boolean).join(' ');
}

function AppShell({ sidebar, main, queue, player }: AppShellProps) {
  const t = useT();
  const queueIsEmpty = queue === null || queue === undefined || queue === false;

  return (
    <div
      className={styles.shell}
      data-testid="app-shell"
      role="application"
      aria-label={t.shell.aria}
    >
      <div
        className={styles.sidebar}
        data-area="sidebar"
        data-testid="app-shell-sidebar"
      >
        {sidebar}
      </div>

      <div className={styles.main} data-area="main" data-testid="app-shell-main">
        {main}
      </div>

      <div
        className={cx(styles.queue, queueIsEmpty ? styles.queueEmpty : undefined)}
        data-area="queue"
        data-testid="app-shell-queue"
        data-empty={queueIsEmpty ? 'true' : 'false'}
        aria-hidden={queueIsEmpty ? 'true' : undefined}
      >
        {queueIsEmpty ? null : queue}
      </div>

      <div
        className={styles.player}
        data-area="player"
        data-testid="app-shell-player"
      >
        {player}
      </div>
    </div>
  );
}

export default AppShell;
