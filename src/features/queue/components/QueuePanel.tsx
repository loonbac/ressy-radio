import type { QueueItemViewModel, RepeatMode } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import QueueList from './QueueList';
import styles from './queue.module.css';

/**
 * QueuePanel — the right-side slide-in queue surface.
 *
 * The panel is mounted in the app shell (PR-8a) inside the queue grid area;
 * `visible` toggles its slide-in animation. When `visible` is `false`, the
 * component returns `null` so it doesn't occupy the DOM or capture focus.
 *
 * Header layout:
 *
 *   - **Title** "Queue" (left)
 *   - **Status indicators** — small uppercase labels for shuffle ("Shuffle
 *     on" / "Shuffle off") and repeat ("Repeat off" / "Repeat all" /
 *     "Repeat one"). The active state is tinted cyan; inactive is muted taupe.
 *   - **Clear** button (ghost variant). Fires `onClear` only when there is
 *     something to clear — the button is disabled when both `items` and
 *     `history` are empty so the user doesn't get a no-op click.
 *   - **Close** button (icon-only `×`). Fires `onClose`.
 *
 * Body:
 *
 *   - Composes `QueueList` with the upcoming + history sections.
 *   - The component is purely a layout/wiring shell — every action is
 *     delegated to a prop callback so `useAppController` (PR-8b) can wire it
 *     to `queueStore.*` without changes to the component surface.
 *
 * Visual: LOON aesthetic — dark card surface, taupe left border on the panel
 * frame (matches the design's right-edge treatment), cyan accents. The slide-
 * in animation is a CSS transform that respects `prefers-reduced-motion`.
 *
 * The component is fully controlled — no local state.
 */
export interface QueuePanelProps {
  visible: boolean;
  items: QueueItemViewModel[];
  history: QueueItemViewModel[];
  cursor: number;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  onClose: () => void;
  onPlayItem: (queueEntryId: string) => void;
  onRemoveItem: (queueEntryId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onClear: () => void;
  /**
   * When `true`, render a one-time "what is this?" tip banner above the
   * queue body. Caller is responsible for dismissing it (parent owns the
   * dismissed-flag state, e.g. in localStorage). Defaults to `false`.
   */
  showTip?: boolean;
  /** Title for the tip banner (i18n key). */
  tipTitle?: string;
  /** Body copy for the tip banner (i18n key). */
  tipBody?: string;
  /** Fires when the user dismisses the tip. */
  onDismissTip?: () => void;
}

function formatRepeatLabel(mode: RepeatMode, t: ReturnType<typeof useT>): string {
  if (mode === 'all') return t.player.repeatAll;
  if (mode === 'one') return t.player.repeatOne;
  return t.player.repeatOff;
}

function QueuePanel({
  visible,
  items,
  history,
  cursor,
  shuffleEnabled,
  repeatMode,
  onClose,
  onPlayItem,
  onRemoveItem,
  onReorder,
  onClear,
  showTip = false,
  tipTitle,
  tipBody,
  onDismissTip,
}: QueuePanelProps) {
  const t = useT();

  if (!visible) return null;

  const isEmpty = items.length === 0 && history.length === 0;
  const totalCount = items.length + history.length;
  const shuffleLabel = shuffleEnabled ? t.queue.shuffleOn : t.queue.shuffleOff;
  const repeatLabel = formatRepeatLabel(repeatMode, t);

  return (
    <aside
      className={styles.queuePanel}
      role="complementary"
      aria-label={t.queue.title}
      data-testid="queue-panel"
      data-visible="true"
    >
      <header className={styles.queueHeader} data-testid="queue-panel-header">
        <div className={styles.queueHeaderTitleRow}>
          <h2 className={styles.queueHeaderTitle}>{t.queue.title}</h2>
          <span className={styles.queueHeaderCount} data-testid="queue-panel-count">
            {totalCount}
          </span>
        </div>
        <div className={styles.queueHeaderStatusRow} data-testid="queue-panel-status">
          <span
            className={[
              styles.queueHeaderStatusItem,
              shuffleEnabled ? styles.queueHeaderStatusItemActive : undefined,
            ]
              .filter(Boolean)
              .join(' ')}
            data-testid="queue-panel-shuffle"
            data-active={shuffleEnabled ? 'true' : 'false'}
          >
            {shuffleLabel}
          </span>
          <span
            className={[
              styles.queueHeaderStatusItem,
              repeatMode !== 'off' ? styles.queueHeaderStatusItemActive : undefined,
            ]
              .filter(Boolean)
              .join(' ')}
            data-testid="queue-panel-repeat"
            data-active={repeatMode !== 'off' ? 'true' : 'false'}
            data-mode={repeatMode}
          >
            {repeatLabel}
          </span>
        </div>
        <div className={styles.queueHeaderActions} data-testid="queue-panel-actions">
          <button
            type="button"
            className={styles.queueHeaderClearButton}
            onClick={onClear}
            disabled={isEmpty}
            aria-label={t.queue.clearAria}
            data-testid="queue-panel-clear"
          >
            {t.queue.clear}
          </button>
          <button
            type="button"
            className={styles.queueHeaderCloseButton}
            onClick={onClose}
            aria-label={t.queue.closeAria}
            title={t.queue.closeTitle}
            data-testid="queue-panel-close"
          >
            ×
          </button>
        </div>
      </header>
      {showTip && tipTitle !== undefined && tipBody !== undefined ? (
        <div className={styles.queueTip} data-testid="queue-tip" role="note">
          <div className={styles.queueTipIcon} aria-hidden="true">
            ⓘ
          </div>
          <div className={styles.queueTipBody}>
            <p className={styles.queueTipTitle}>{tipTitle}</p>
            <p className={styles.queueTipText}>{tipBody}</p>
          </div>
          {onDismissTip ? (
            <button
              type="button"
              className={styles.queueTipDismiss}
              onClick={onDismissTip}
              aria-label={t.queue.closeAria}
              data-testid="queue-tip-dismiss"
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}
      <div className={styles.queueBody} data-testid="queue-panel-body">
        <QueueList
          items={items}
          history={history}
          cursor={cursor}
          onPlayItem={onPlayItem}
          onRemoveItem={onRemoveItem}
          onReorder={onReorder}
        />
      </div>
    </aside>
  );
}

export default QueuePanel;
