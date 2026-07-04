import type { KeyboardEvent } from 'react';
import type { PlaylistSummary } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import Button from '../../../components/common/Button';
import EmptyState from '../../../components/common/EmptyState';
import styles from './playlists.module.css';

/**
 * PlaylistList — sidebar-friendly compact list of playlists.
 *
 * Mirrors the LOON `PlaylistList.svelte` reference. Each row carries the
 * playlist name (truncated with ellipsis) and a small dark-cyan track-count
 * pill on the right. The selected playlist gets a cyan left-border indicator
 * and a faint cyan background tint — the same selection treatment used by
 * `TrackTable` so the visual language stays consistent across surfaces.
 *
 * The row is focusable (Tab + Enter/Space activate). Keyboard activation is
 * routed through the same `onSelectPlaylist` callback as a mouse click so the
 * parent component does not need to wire a separate handler for accessibility.
 *
 * The "New Playlist" button lives above the list; it is the only path to
 * creating a new playlist from this surface. When `playlists` is empty, the
 * button is rendered inside the `EmptyState` instead, so the user has a
 * single, always-visible affordance.
 *
 * The component is fully controlled — `playlists` and `selectedPlaylistId`
 * arrive via props. No store access, no local state.
 */
export interface PlaylistListProps {
  playlists: PlaylistSummary[];
  selectedPlaylistId?: string;
  onCreatePlaylist: () => void;
  onSelectPlaylist: (playlistId: string) => void;
}

function PlaylistList({
  playlists,
  selectedPlaylistId,
  onCreatePlaylist,
  onSelectPlaylist,
}: PlaylistListProps) {
  const t = useT();

  if (playlists.length === 0) {
    return (
      <div className={styles.playlistListEmpty} data-testid="playlist-list-empty">
        <EmptyState
          title={t.scan.noPlaylistsYet}
          hint={t.playlist.emptyHint}
          actionLabel={t.scan.newPlaylist}
          onAction={onCreatePlaylist}
        />
      </div>
    );
  }

  return (
    <div className={styles.playlistList} data-testid="playlist-list">
      <div className={styles.playlistListHeader}>
        <span className={styles.playlistListTitle}>{t.nav.playlists}</span>
        <Button
          variant="primary"
          {...(styles.playlistListCreate !== undefined ? { className: styles.playlistListCreate } : {})}
          onClick={onCreatePlaylist}
          data-testid="playlist-list-create-button"
        >
          {t.scan.newPlaylist}
        </Button>
      </div>

      <div className={styles.playlistListItems} role="list">
        {playlists.map((playlist) => (
          <PlaylistListItem
            key={playlist.id}
            playlist={playlist}
            isSelected={playlist.id === selectedPlaylistId}
            onSelect={onSelectPlaylist}
          />
        ))}
      </div>
    </div>
  );
}

interface PlaylistListItemProps {
  playlist: PlaylistSummary;
  isSelected: boolean;
  onSelect: (playlistId: string) => void;
}

function PlaylistListItem({ playlist, isSelected, onSelect }: PlaylistListItemProps) {
  const t = useT();

  function handleClick(): void {
    onSelect(playlist.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(playlist.id);
    }
  }

  const rowClass = [
    styles.playlistItem,
    'anim-slide-in-left',
    isSelected ? styles.playlistItemSelected : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rowClass}
      role="listitem"
      tabIndex={0}
      aria-selected={isSelected}
      aria-current={isSelected ? 'true' : undefined}
      aria-label={t.playlist.openAria(playlist.name)}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      data-testid="playlist-list-item"
      data-playlist-id={playlist.id}
    >
      <span className={styles.playlistItemName} title={playlist.name}>
        {playlist.name}
      </span>
      <span className={styles.playlistItemCount}>{t.playlist.trackCount(playlist.trackCount)}</span>
    </div>
  );
}

export default PlaylistList;
