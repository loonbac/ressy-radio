import { useEffect, useState } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';
import type { TrackViewModel } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import Button from '../../../components/common/Button';
import { formatTime } from '../../../utils/format';
import styles from './playlists.module.css';

/**
 * PlaylistEditor — edit a single playlist (name + track order).
 *
 * Two surface elements:
 *
 * 1. **Inline-editable name.** The header shows the playlist name as a
 *    clickable span; clicking it swaps the span for an `<input>` that mirrors
 *    the same width. Enter or blur commits via `onRename`; Escape cancels the
 *    edit and reverts to the original name. The "Edit" pencil button is an
 *    explicit affordance for users who don't know the header is clickable.
 *    The local `nameDraft` is the only piece of local state — when it matches
 *    `playlist.name` (i.e. the user hasn't edited) the input falls back to the
 *    source-of-truth from props.
 *
 * 2. **Track list with per-row remove + up/down reorder buttons.** The rows
 *    are rendered inline (not via `TrackTable`) because `TrackTable` doesn't
 *    expose remove or reorder actions. The row layout matches `TrackTable`
 *    visually (title / artist / album / duration / actions) so the two
 *    surfaces read as the same component family.
 *
 * The component is fully controlled for data (`playlist.tracks`) and intent
 * (`onRename`, `onRemoveTrack`, `onReorder`); the only local state is the
 * name-edit draft. Reorder buttons disable at the boundaries (top has ▲
 * disabled, bottom has ▼ disabled) so the user never sees a "reorder to
 * nowhere" affordance.
 */
export interface PlaylistEditorProps {
  playlist: {
    id: string;
    name: string;
    tracks: TrackViewModel[];
  };
  onRename: (playlistId: string, name: string) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onReorder: (playlistId: string, fromIndex: number, toIndex: number) => void;
}

function formatArtists(artists: string[], t: ReturnType<typeof useT>): string {
  if (artists.length === 0) return t.track.unknownArtist;
  return artists.join(', ');
}

function PlaylistEditor({
  playlist,
  onRename,
  onRemoveTrack,
  onReorder,
}: PlaylistEditorProps) {
  const t = useT();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(playlist.name);

  // Sync draft when the source-of-truth playlist name changes externally
  // (e.g. another workspace renamed it). Only sync while NOT editing so
  // an in-progress edit is never clobbered.
  useEffect(() => {
    if (!isEditingName) {
      setNameDraft(playlist.name);
    }
  }, [playlist.name, isEditingName]);

  function startEditing(): void {
    setNameDraft(playlist.name);
    setIsEditingName(true);
  }

  function cancelEditing(): void {
    setNameDraft(playlist.name);
    setIsEditingName(false);
  }

  function commitRename(): void {
    const trimmed = nameDraft.trim();
    if (trimmed.length > 0 && trimmed !== playlist.name) {
      onRename(playlist.id, trimmed);
    }
    setNameDraft(trimmed.length > 0 ? trimmed : playlist.name);
    setIsEditingName(false);
  }

  function handleNameChange(event: ChangeEvent<HTMLInputElement>): void {
    setNameDraft(event.target.value);
  }

  function handleNameKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitRename();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditing();
    }
  }

  function handleMoveUp(index: number): void {
    if (index <= 0) return;
    onReorder(playlist.id, index, index - 1);
  }

  function handleMoveDown(index: number): void {
    if (index >= playlist.tracks.length - 1) return;
    onReorder(playlist.id, index, index + 1);
  }

  const totalDuration = playlist.tracks.reduce(
    (sum, track) => sum + track.durationSeconds,
    0,
  );

  const trackCountLabel = t.playlist.trackCount(playlist.tracks.length);
  const metaLabel = t.playlist.trackDurationMeta(trackCountLabel, formatTime(totalDuration));

  return (
    <div className={styles.playlistEditor} data-testid="playlist-editor">
      <div className={styles.playlistEditorHeader}>
        <div className={styles.playlistNameRow}>
          {isEditingName ? (
            <input
              type="text"
              className={styles.playlistNameInput}
              value={nameDraft}
              onChange={handleNameChange}
              onKeyDown={handleNameKeyDown}
              onBlur={commitRename}
              aria-label={t.playlist.rename}
              autoFocus
              data-testid="playlist-name-input"
            />
          ) : (
            <button
              type="button"
              className={styles.playlistName}
              onClick={startEditing}
              title={t.playlist.rename}
              data-testid="playlist-name-display"
            >
              {playlist.name}
            </button>
          )}
          <Button
            variant="ghost"
            {...(styles.playlistRenameButton !== undefined
              ? { className: styles.playlistRenameButton }
              : {})}
            onClick={isEditingName ? cancelEditing : startEditing}
            data-testid="playlist-rename-button"
          >
            {isEditingName ? t.playlist.renameCancel : t.playlist.rename}
          </Button>
        </div>

        <div className={styles.playlistMeta}>{metaLabel}</div>
      </div>

      {playlist.tracks.length === 0 ? (
        <div className={styles.playlistEditorEmpty} data-testid="playlist-editor-empty">
          <p className={styles.playlistEditorEmptyTitle}>{t.playlist.empty}</p>
          <p className={styles.playlistEditorEmptyHint}>{t.playlist.emptyHint}</p>
        </div>
      ) : (
        <div className={styles.playlistEditorTable} data-testid="playlist-editor-table">
          <div className={styles.playlistEditorTableHeader}>
            <span>#</span>
            <span>Title</span>
            <span>Artist</span>
            <span>Album</span>
            <span className={styles.playlistEditorTableHeaderDuration}>Duration</span>
            <span className={styles.playlistEditorTableHeaderActions}>Actions</span>
          </div>
          {playlist.tracks.map((track, index) => (
            <PlaylistEditorRow
              key={track.id}
              index={index}
              total={playlist.tracks.length}
              track={track}
              playlistId={playlist.id}
              onMoveUp={handleMoveUp}
              onMoveDown={handleMoveDown}
              onRemoveTrack={onRemoveTrack}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface PlaylistEditorRowProps {
  index: number;
  total: number;
  track: TrackViewModel;
  playlistId: string;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
}

function PlaylistEditorRow({
  index,
  total,
  track,
  playlistId,
  onMoveUp,
  onMoveDown,
  onRemoveTrack,
}: PlaylistEditorRowProps) {
  const t = useT();
  const canMoveUp = index > 0;
  const canMoveDown = index < total - 1;

  return (
    <div
      className={styles.playlistEditorRow}
      data-testid="playlist-editor-row"
      data-track-id={track.id}
      data-row-index={index}
    >
      <span className={styles.playlistEditorRowIndex}>{index + 1}</span>
      <span className={[styles.playlistEditorCell, styles.playlistEditorCellTitle].join(' ')}>
        {track.title}
      </span>
      <span className={[styles.playlistEditorCell, styles.playlistEditorCellArtist].join(' ')}>
        {formatArtists(track.artists, t)}
      </span>
      <span className={[styles.playlistEditorCell, styles.playlistEditorCellAlbum].join(' ')}>
        {track.album}
      </span>
      <span
        className={[
          styles.playlistEditorCell,
          styles.playlistEditorCellDuration,
        ].join(' ')}
      >
        {formatTime(track.durationSeconds)}
      </span>
      <span
        className={[
          styles.playlistEditorCell,
          styles.playlistEditorCellActions,
        ].join(' ')}
      >
        <button
          type="button"
          className={styles.playlistEditorReorderButton}
          onClick={() => onMoveUp(index)}
          disabled={!canMoveUp}
          aria-label={t.playlist.rowMoveUpAria(track.title)}
          data-testid="playlist-row-move-up"
        >
          ▲
        </button>
        <button
          type="button"
          className={styles.playlistEditorReorderButton}
          onClick={() => onMoveDown(index)}
          disabled={!canMoveDown}
          aria-label={t.playlist.rowMoveDownAria(track.title)}
          data-testid="playlist-row-move-down"
        >
          ▼
        </button>
        <button
          type="button"
          className={styles.playlistEditorRemoveButton}
          onClick={() => onRemoveTrack(playlistId, track.id)}
          aria-label={t.playlist.rowRemoveAria(track.title)}
          data-testid="playlist-row-remove"
        >
          {t.playlist.delete}
        </button>
      </span>
    </div>
  );
}

export default PlaylistEditor;
