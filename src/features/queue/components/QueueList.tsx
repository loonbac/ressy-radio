import type { KeyboardEvent } from 'react';
import type { QueueItemViewModel } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import EmptyState from '../../../components/common/EmptyState';
import { formatTime } from '../../../utils/format';
import styles from './queue.module.css';

/**
 * QueueList — render the queue + history surfaces as a stacked list.
 *
 * Layout (top-to-bottom):
 *
 *   1. **Upcoming queue** — one row per `QueueItemViewModel` in `items`, in
 *      order. The currently-playing row (at index `cursor`) gets a cyan left
 *      border + faint cyan background tint so the user can locate "now playing"
 *      at a glance. Rows are focusable (Tab + Enter/Space activate) and call
 *      `onPlayItem` with the row's queue entry id. Each row carries:
 *        - track title (ellipsis-truncated)
 *        - artist (ellipsis-truncated)
 *        - duration (`mm:ss` or `h:mm:ss`)
 *        - source label ("From playlist", "From library", or "Manual queue")
 *        - move up / move down buttons (reorder, boundary-aware)
 *        - remove (X) button
 *
 *   2. **Separator** — visible when `history.length > 0`. Renders an uppercase
 *      "History" label that matches the LOON cyan-label treatment used in
 *      `PlaylistList`'s header.
 *
 *   3. **History** — one row per `QueueItemViewModel` in `history`, in
 *      chronological order. History rows are display-only (no reorder, no
 *      remove, no click-to-play) so the user understands the distinction
 *      between "what's next" and "what was played". This mirrors the Spotify
 *      UX where the history surface is informational, not actionable.
 *
 * The component is fully controlled — `items`, `history`, and `cursor` arrive
 * via props. No store access, no local state. The empty state renders when
 * both `items` and `history` are empty so the user gets a single, unified
 * "queue is empty" message instead of two stacked empty states.
 */
export interface QueueListProps {
  items: QueueItemViewModel[];
  history: QueueItemViewModel[];
  cursor: number;
  onPlayItem: (queueEntryId: string) => void;
  onRemoveItem: (queueEntryId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

function formatArtists(artists: string[], t: ReturnType<typeof useT>): string {
  if (artists.length === 0) return t.track.unknownArtist;
  return artists.join(', ');
}

function formatSourceLabel(
  source: QueueItemViewModel['source'],
  t: ReturnType<typeof useT>,
): string {
  if (source === 'library') return t.queue.fromLibrary;
  if (source === 'playlist') return t.queue.fromPlaylist;
  return t.queue.fromManual;
}

function QueueList({
  items,
  history,
  cursor,
  onPlayItem,
  onRemoveItem,
  onReorder,
}: QueueListProps) {
  const t = useT();

  if (items.length === 0 && history.length === 0) {
    return (
      <div className={styles.queueListEmpty} data-testid="queue-list-empty">
        <EmptyState title={t.queue.empty} hint={t.queue.emptyHint} />
      </div>
    );
  }

  return (
    <div className={styles.queueList} data-testid="queue-list">
      {items.length > 0 ? (
        <ul className={styles.queueListItems} data-testid="queue-list-items" role="list">
          {items.map((item, index) => {
            const isCurrent = index === cursor;
            const canMoveUp = index > 0 && !isCurrent;
            const canMoveDown = index < items.length - 1 && !isCurrent;
            return (
              <QueueListRow
                key={item.id}
                item={item}
                index={index}
                total={items.length}
                isCurrent={isCurrent}
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
                onPlay={onPlayItem}
                onRemove={onRemoveItem}
                onReorder={onReorder}
              />
            );
          })}
        </ul>
      ) : null}

      {history.length > 0 ? (
        <section className={styles.historySection} data-testid="queue-history-section">
          <div className={styles.historyHeader}>
            <span className={styles.historyHeaderLabel}>{t.queue.history}</span>
            <span className={styles.historyHeaderCount}>{history.length}</span>
          </div>
          <ul className={styles.queueListItems} data-testid="queue-history-items" role="list">
            {history.map((item) => (
              <QueueHistoryRow key={item.id} item={item} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

interface QueueListRowProps {
  item: QueueItemViewModel;
  index: number;
  total: number;
  isCurrent: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onPlay: (queueEntryId: string) => void;
  onRemove: (queueEntryId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

function QueueListRow({
  item,
  index,
  total,
  isCurrent,
  canMoveUp,
  canMoveDown,
  onPlay,
  onRemove,
  onReorder,
}: QueueListRowProps) {
  const t = useT();

  function handleClick(): void {
    onPlay(item.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLLIElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      // Skip when the focused element is one of the inline action buttons so
      // each action button can own its own activation semantics.
      const target = event.target as HTMLElement | null;
      const tag = target?.dataset['queueAction'];
      if (tag === 'play' || tag === 'remove' || tag === 'move-up' || tag === 'move-down') return;
      event.preventDefault();
      onPlay(item.id);
    }
  }

  function handleMoveUp(): void {
    if (!canMoveUp) return;
    onReorder(index, index - 1);
  }

  function handleMoveDown(): void {
    if (!canMoveDown) return;
    onReorder(index, index + 1);
  }

  const rowClass = [styles.queueItem, 'anim-slide-in-right', isCurrent ? styles.queueItemCurrent : undefined]
    .filter(Boolean)
    .join(' ');

  // The test count uses `total` so the file stays self-contained even though
  // `total` is derived from props (lint won't drop an unused-var here because
  // it's part of the row's contract; we keep the prop for future use cases
  // such as drag-to-reorder boundary highlighting).
  void total;

  const artistLabel = formatArtists(item.track.artists, t);
  const sourceLabel = formatSourceLabel(item.source, t);

  return (
    <li
      className={rowClass}
      role="listitem"
      tabIndex={isCurrent ? -1 : 0}
      aria-current={isCurrent ? 'true' : undefined}
      aria-label={t.queue.rowPlayAria(item.track.title, artistLabel)}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      data-testid="queue-row"
      data-queue-entry-id={item.id}
      data-current={isCurrent ? 'true' : 'false'}
    >
      <div className={styles.queueItemInfo}>
        <span className={styles.queueItemTitle}>{item.track.title}</span>
        <span className={styles.queueItemArtist}>{artistLabel}</span>
        <span className={styles.queueItemMeta}>
          <span className={styles.queueItemDuration}>{formatTime(item.track.durationSeconds)}</span>
          <span className={styles.queueItemSource}>{sourceLabel}</span>
        </span>
      </div>
      <div className={styles.queueItemActions} data-testid="queue-row-actions">
        <button
          type="button"
          className={styles.queueItemActionButton}
          onClick={(event) => {
            event.stopPropagation();
            handleMoveUp();
          }}
          disabled={!canMoveUp}
          aria-label={t.queue.rowMoveUpAria(item.track.title)}
          data-testid="queue-row-move-up"
          data-queue-action="move-up"
        >
          ▲
        </button>
        <button
          type="button"
          className={styles.queueItemActionButton}
          onClick={(event) => {
            event.stopPropagation();
            handleMoveDown();
          }}
          disabled={!canMoveDown}
          aria-label={t.queue.rowMoveDownAria(item.track.title)}
          data-testid="queue-row-move-down"
          data-queue-action="move-down"
        >
          ▼
        </button>
        <button
          type="button"
          className={styles.queueItemRemoveButton}
          onClick={(event) => {
            event.stopPropagation();
            onRemove(item.id);
          }}
          aria-label={t.queue.rowRemoveAria(item.track.title)}
          data-testid="queue-row-remove"
          data-queue-action="remove"
        >
          ×
        </button>
      </div>
    </li>
  );
}

interface QueueHistoryRowProps {
  item: QueueItemViewModel;
}

function QueueHistoryRow({ item }: QueueHistoryRowProps) {
  const t = useT();

  const artistLabel = formatArtists(item.track.artists, t);
  const sourceLabel = formatSourceLabel(item.source, t);

  return (
    <li
      className={styles.queueItem}
      data-testid="queue-history-row"
      data-queue-entry-id={item.id}
    >
      <div className={styles.queueItemInfo}>
        <span className={styles.queueItemTitle}>{item.track.title}</span>
        <span className={styles.queueItemArtist}>{artistLabel}</span>
        <span className={styles.queueItemMeta}>
          <span className={styles.queueItemDuration}>{formatTime(item.track.durationSeconds)}</span>
          <span className={styles.queueItemSource}>{sourceLabel}</span>
        </span>
      </div>
    </li>
  );
}

export default QueueList;
