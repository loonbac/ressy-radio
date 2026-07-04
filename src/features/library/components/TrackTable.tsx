import { useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { ArtworkRef } from '../../../types/music';
import { useT } from '../../../i18n/I18nProvider';
import EmptyState from '../../../components/common/EmptyState';
import Icon from '../../../components/common/Icon';
import ArtworkImage from '../../../components/common/ArtworkImage';
import TrackDetailsModal from './TrackDetailsModal';
import { formatTime } from '../../../utils/format';
import styles from './library.module.css';

/**
 * TrackTable — table-like list of tracks (CSS grid, not HTML table).
 *
 * Renders one row per track with five columns: Title, Artist(s), Album,
 * Duration, and an optional "Queue" action. The component uses CSS grid
 * (`display: grid` + `grid-template-columns: subgrid` on the rows) to align
 * cells across the table while keeping the row itself keyboard-focusable.
 *
 * The whole row is focusable and Enter/Space activate the track (firing
 * `onPlayTrack`). When `onQueueTrack` is provided, a sibling button labelled
 * "+ Q" sits in the actions column; right-click on the row (`contextmenu`)
 * also fires `onQueueTrack` so the user has two paths to queueing.
 *
 * The currently-selected track row is highlighted with the LOON cyan
 * border-left accent + faint cyan tint; ARIA state (`aria-current="true"` +
 * `aria-selected="true"`) is also surfaced for screen readers.
 *
 * The component is fully controlled — no internal selection state. When the
 * list is empty, an `EmptyState` is rendered instead of an empty grid.
 */
export interface TrackTableTrack {
  id: string;
  title: string;
  artists: string[];
  album: string;
  durationSeconds: number;
  artwork?: ArtworkRef;
}

export interface TrackTableProps {
  tracks: TrackTableTrack[];
  selectedTrackId?: string;
  onPlayTrack: (trackId: string) => void;
  /** When provided, a per-row queue button + right-click action appear. */
  onQueueTrack?: (trackId: string) => void;
  emptyTitle?: string;
  emptyHint?: string;
}

function formatArtists(artists: string[], t: ReturnType<typeof useT>): string {
  if (artists.length === 0) return t.track.unknownArtist;
  return artists.join(', ');
}

function TrackTable({
  tracks,
  selectedTrackId,
  onPlayTrack,
  onQueueTrack,
  emptyTitle,
  emptyHint,
}: TrackTableProps) {
  const t = useT();
  const resolvedTitle = emptyTitle ?? t.empty.noTracks;
  const resolvedHint = emptyHint ?? t.empty.noResults;
  const [detailsId, setDetailsId] = useState<string | null>(null);

  if (tracks.length === 0) {
    return (
      <div data-testid="track-table-empty">
        <EmptyState title={resolvedTitle} hint={resolvedHint} />
      </div>
    );
  }

  const queueEnabled = onQueueTrack !== undefined;

  return (
    <div
      className={`${styles.trackTable} anim-rise-in`}
      role="grid"
      aria-rowcount={tracks.length + 1}
      data-testid="track-table"
    >
      <div className={styles.trackTableHeader} role="row" aria-rowindex={1}>
        <span role="columnheader">Title</span>
        <span className={styles.trackTableHeaderArtist} role="columnheader">
          Artist
        </span>
        <span className={styles.trackTableHeaderAlbum} role="columnheader">
          Album
        </span>
        <span className={styles.trackTableHeaderDuration} role="columnheader">
          Duration
        </span>
        <span className={styles.trackTableHeaderQueue} role="columnheader">
          {queueEnabled ? t.player.queue : '\u00A0'}
        </span>
      </div>

      {tracks.map((track, index) => {
        const isSelected = track.id === selectedTrackId;
        return (
          <TrackRow
            key={track.id}
            track={track}
            rowIndex={index + 2}
            isSelected={isSelected}
            onPlay={() => onPlayTrack(track.id)}
            onQueue={onQueueTrack}
            onShowDetails={setDetailsId}
          />
        );
      })}

      {detailsId !== null ? (
        <TrackDetailsModal trackId={detailsId} onClose={() => setDetailsId(null)} />
      ) : null}
    </div>
  );
}

interface TrackRowProps {
  track: TrackTableTrack;
  rowIndex: number;
  isSelected: boolean;
  onPlay: () => void;
  onQueue: ((trackId: string) => void) | undefined;
  onShowDetails: (trackId: string) => void;
}

function TrackRow({ track, rowIndex, isSelected, onPlay, onQueue, onShowDetails }: TrackRowProps) {
  const t = useT();

  function handleDetailsClick(event: MouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    onShowDetails(track.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      // Skip when the focused element is an action button (it has its own activation).
      const target = event.target as HTMLElement | null;
      if (
        target !== null &&
        (target.dataset['queueButton'] === 'true' || target.dataset['detailsButton'] === 'true')
      )
        return;
      event.preventDefault();
      onPlay();
    }
  }

  function handleContextMenu(event: MouseEvent<HTMLDivElement>): void {
    if (onQueue === undefined) return;
    event.preventDefault();
    onQueue(track.id);
  }

  function handleQueueClick(event: MouseEvent<HTMLButtonElement>): void {
    // Stop the click from bubbling to the row's onPlay handler.
    event.stopPropagation();
    onQueue?.(track.id);
  }

  const rowClass = [styles.trackRow, isSelected ? styles.trackRowSelected : undefined]
    .filter(Boolean)
    .join(' ');

  const artistLabel = formatArtists(track.artists, t);

  return (
    <div
      className={rowClass}
      role="row"
      aria-rowindex={rowIndex}
      aria-selected={isSelected}
      aria-current={isSelected ? 'true' : undefined}
      aria-label={t.track.playAria(track.title, artistLabel)}
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
      data-testid="track-row"
      data-track-id={track.id}
    >
      <span
        className={[styles.trackCell, styles.trackCellTitle].join(' ')}
        role="gridcell"
      >
        <ArtworkImage
          {...(track.artwork !== undefined ? { artwork: track.artwork } : {})}
          alt=""
          size="thumb"
          className={styles.trackThumb ?? ''}
        />
        <span className={styles.trackTitleText}>{track.title}</span>
      </span>
      <span
        className={[styles.trackCell, styles.trackCellArtist].join(' ')}
        role="gridcell"
      >
        {artistLabel}
      </span>
      <span
        className={[styles.trackCell, styles.trackCellAlbum].join(' ')}
        role="gridcell"
      >
        {track.album}
      </span>
      <span
        className={[styles.trackCell, styles.trackCellDuration].join(' ')}
        role="gridcell"
      >
        {formatTime(track.durationSeconds)}
      </span>
      <span
        className={[styles.trackCell, styles.trackCellQueue].join(' ')}
        role="gridcell"
      >
        <button
          type="button"
          className={styles.trackInfoButton}
          onClick={handleDetailsClick}
          aria-label={t.details.open(track.title)}
          data-testid="track-row-info-button"
          data-details-button="true"
        >
          <Icon name="info" size={16} aria-hidden />
        </button>
        {onQueue !== undefined ? (
          <button
            type="button"
            className={styles.trackQueueButton}
            onClick={handleQueueClick}
            aria-label={t.track.queueAria(track.title)}
            data-testid="track-row-queue-button"
            data-queue-button="true"
          >
            + Q
          </button>
        ) : null}
      </span>
    </div>
  );
}

export default TrackTable;
