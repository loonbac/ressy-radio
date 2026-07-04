import { useState } from 'react';
import type { FormEvent } from 'react';
import { createId } from '../../../utils/ids';
import { useT } from '../../../i18n/I18nProvider';
import type { PlaylistSummary, TrackViewModel } from '../../../types/ui';
import Button from '../../../components/common/Button';
import EmptyState from '../../../components/common/EmptyState';
import PlaylistList from './PlaylistList';
import PlaylistEditor from './PlaylistEditor';
import styles from './playlists.module.css';

/**
 * PlaylistWorkspace — the feature orchestrator for the playlists surface.
 *
 * Two-panel layout:
 *
 * - **Left:** `PlaylistList` (sidebar) — compact list of `PlaylistSummary`s
 *   plus an inline create form so the user can add a new playlist without
 *   leaving the sidebar.
 * - **Right:** `PlaylistEditor` when a playlist is selected, `EmptyState`
 *   ("Pick a playlist") when nothing is selected. The Play / Delete buttons
 *   live at the top of the right panel when a playlist is selected.
 *
 * Selection model: the parent can supply `selectedPlaylist` to drive the
 * detail panel externally (the "controlled" path — used by `useAppController`
 * in PR-8b). When `selectedPlaylist` is not provided, the workspace tracks
 * its own selection internally and updates it on sidebar click — the
 * "uncontrolled" path that keeps the component usable as a standalone
 * surface and trivial to test in isolation. When the parent does pass
 * `selectedPlaylist`, its value always wins; the internal id is purely a
 * fallback for transient renders.
 *
 * The workspace owns three pieces of local state:
 *
 * - `internalSelectedId` — the sidebar selection when `selectedPlaylist` is
 *   not supplied (see above).
 * - `pendingCreateName` — the value of the "Create playlist" inline input.
 *   Submitting a non-empty name fires `onCreate(name)` and clears the input.
 * - `pendingDeleteId` — set to a playlist id when the user clicks Delete; the
 *   Delete button switches to a "Confirm / Cancel" pair so accidental deletes
 *   don't fire `onDelete` immediately (matches the Spotify-style "are you
 *   sure?" pattern). Cleared on confirm or cancel, or whenever the user
 *   switches selections.
 */
export interface PlaylistWorkspaceProps {
  selectedPlaylist?: {
    id: string;
    name: string;
    tracks: TrackViewModel[];
  };
  playlists: PlaylistSummary[];
  onCreate: (name: string) => void;
  onRename: (playlistId: string, name: string) => void;
  onDelete: (playlistId: string) => void;
  onAddTracks: (playlistId: string, trackIds: string[]) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onReorder: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onPlayPlaylist: (playlistId: string) => void;
}

function PlaylistWorkspace({
  selectedPlaylist,
  playlists,
  onCreate,
  onRename,
  onDelete,
  onAddTracks: _onAddTracks,
  onRemoveTrack,
  onReorder,
  onPlayPlaylist,
}: PlaylistWorkspaceProps) {
  const t = useT();
  const [internalSelectedId, setInternalSelectedId] = useState<string | undefined>(
    selectedPlaylist?.id,
  );
  const [pendingCreateName, setPendingCreateName] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Effective selected id: parent-supplied wins; otherwise the internal id.
  const effectiveSelectedId = selectedPlaylist?.id ?? internalSelectedId;

  function handleSelect(playlistId: string): void {
    setInternalSelectedId(playlistId);
    setPendingDeleteId(null);
  }

  function handleCreateClick(): void {
    const trimmed = pendingCreateName.trim();
    if (trimmed.length === 0) return;
    onCreate(trimmed);
    setPendingCreateName('');
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    handleCreateClick();
  }

  function handleDeleteClick(): void {
    if (selectedPlaylist === undefined && effectiveSelectedId === undefined) return;
    setPendingDeleteId(effectiveSelectedId ?? null);
  }

  function handleDeleteConfirm(): void {
    if (pendingDeleteId === null) return;
    onDelete(pendingDeleteId);
    setPendingDeleteId(null);
  }

  function handleDeleteCancel(): void {
    setPendingDeleteId(null);
  }

  function handlePlayClick(): void {
    if (effectiveSelectedId === undefined) return;
    onPlayPlaylist(effectiveSelectedId);
  }

  return (
    <div className={styles.playlistWorkspace} data-testid="playlist-workspace">
      <aside className={styles.playlistSidebar} data-testid="playlist-workspace-sidebar">
        <PlaylistList
          playlists={playlists}
          {...(effectiveSelectedId !== undefined ? { selectedPlaylistId: effectiveSelectedId } : {})}
          onCreatePlaylist={() => {
            // The sidebar's "New Playlist" button creates a new playlist with a
            // unique default name ("New Playlist", "New Playlist 2", etc.) and
            // fires `onCreate` immediately so the user has a working playlist
            // to rename / populate. This mirrors the Spotify-style "click +
            // rename" flow. Names are scoped to the current playlists list to
            // avoid collisions with existing defaults.
            const placeholder = t.playlist.createPlaceholder;
            let suffix = 1;
            let candidate = placeholder;
            const existing = new Set(playlists.map((p) => p.name));
            while (existing.has(candidate)) {
              suffix += 1;
              candidate = `${placeholder} ${suffix}`;
            }
            const newId = createId('playlist');
            onCreate(candidate);
            // Pre-select the new playlist so the editor opens. The internal id
            // is used because the parent hasn't yet seen the new playlist in
            // its `playlists` prop on this render pass.
            setInternalSelectedId(newId);
            setPendingCreateName('');
          }}
          onSelectPlaylist={handleSelect}
        />

        <form
          className={`${styles.playlistCreateForm} anim-rise-in`}
          onSubmit={handleCreateSubmit}
          data-testid="playlist-create-form"
        >
          <label className={styles.playlistCreateLabel} htmlFor="playlist-create-input">
            {t.playlist.createTitle}
          </label>
          <div className={styles.playlistCreateRow}>
            <input
              id="playlist-create-input"
              type="text"
              className={styles.playlistCreateInput}
              placeholder={t.playlist.createInputPlaceholder}
              value={pendingCreateName}
              onChange={(event) => setPendingCreateName(event.target.value)}
              data-testid="playlist-create-input"
            />
            <Button
              variant="primary"
              onClick={handleCreateClick}
              disabled={pendingCreateName.trim().length === 0}
              data-testid="playlist-create-button"
            >
              {t.playlist.createButton}
            </Button>
          </div>
        </form>
      </aside>

      <main className={styles.playlistMain} data-testid="playlist-workspace-main">
        {selectedPlaylist === undefined ? (
          <div className={styles.playlistMainEmpty} data-testid="playlist-main-empty">
            <EmptyState
              title={t.empty.pickPlaylist}
              hint={t.empty.pickPlaylistHint}
            />
          </div>
        ) : (
          <>
            <div className={styles.playlistActions} data-testid="playlist-actions">
              <Button
                variant="primary"
                onClick={handlePlayClick}
                data-testid="playlist-play-button"
              >
                {t.playlist.play}
              </Button>
              {pendingDeleteId === selectedPlaylist.id ? (
                <>
                  <Button
                    variant="danger"
                    onClick={handleDeleteConfirm}
                    data-testid="playlist-delete-confirm"
                  >
                    {t.playlist.deleteConfirm}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={handleDeleteCancel}
                    data-testid="playlist-delete-cancel"
                  >
                    {t.playlist.deleteCancel}
                  </Button>
                </>
              ) : (
                <Button
                  variant="danger"
                  onClick={handleDeleteClick}
                  data-testid="playlist-delete-button"
                >
                  {t.playlist.delete}
                </Button>
              )}
            </div>
            <PlaylistEditor
              playlist={selectedPlaylist}
              onRename={onRename}
              onRemoveTrack={onRemoveTrack}
              onReorder={onReorder}
            />
          </>
        )}
      </main>
    </div>
  );
}

export default PlaylistWorkspace;
