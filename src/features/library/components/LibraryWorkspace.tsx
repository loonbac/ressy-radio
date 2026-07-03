import type {
  AlbumSummary,
  ArtistSummary,
  ScanProgress,
  ScanState,
  TrackViewModel,
  AppSection,
} from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import SearchBar from './SearchBar';
import ArtistGrid from './ArtistGrid';
import AlbumGrid from './AlbumGrid';
import TrackTable from './TrackTable';
import EmptyState from '../../../components/common/EmptyState';
import StatusPanel from '../../../components/common/StatusPanel';
import Button from '../../../components/common/Button';
import Icon from '../../../components/common/Icon';
import styles from './library.module.css';

/**
 * LibraryWorkspace — the feature orchestrator for the library surface.
 *
 * The library is loaded from the Subsonic server (the app is a client of the
 * server — there is no local folder picker). The scan-state machine drives the
 * presentation:
 *
 * - `idle` / `scanning`  → StatusPanel(loading) while the server library loads
 * - `empty`              → EmptyState ("no music on the server") + reload action
 * - `error`              → StatusPanel(error) + retry action → onRescan
 * - `complete`           → SearchBar + section-specific grid/table
 *
 * Inside the complete state:
 * - `artists`                 → ArtistGrid
 * - `albums`                  → AlbumGrid
 * - `tracks` / `library` / `search` → TrackTable
 * - `playlists`               → EmptyState (handled by PlaylistWorkspace in Phase 6)
 *
 * The workspace is fully controlled — every datum and every callback arrives
 * through props (no store access). Local state is intentionally absent: the
 * design contract for `LibraryWorkspace` is "no local copies of tracks/albums/
 * artists" and the parent (`useAppController` in PR-8b) is the single source of
 * truth for sort/view preferences if those ever land.
 *
 * All data flowing through props is pre-filtered upstream by the library
 * selectors; this component only routes the right slice into the right grid.
 */
export interface LibraryWorkspaceProps {
  activeSection: AppSection;
  scanStatus: ScanState;
  scanProgress: ScanProgress;
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  tracks: TrackViewModel[];
  searchQuery: string;
  selectedTrackId?: string;
  error?: string;
  /** Drill-down heading (artist/album name) shown instead of the generic
   *  section title when viewing a filtered track list. */
  heading?: string;
  sourceLabel?: string;
  onSearchChange: (query: string) => void;
  onPlayTrack: (trackId: string) => void;
  /** Play the whole current track set in shuffled order. */
  onPlayAllShuffled?: () => void;
  onQueueTrack?: (trackId: string) => void;
  onAddToPlaylist?: (trackId: string, playlistId: string) => void;
  /** Reload the library from the server (retry on error / manual refresh). */
  onRescan: () => void;
  onSelectArtist: (artistId: string) => void;
  onSelectAlbum: (albumId: string) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sectionTitle(activeSection: AppSection, t: ReturnType<typeof useT>): string {
  switch (activeSection) {
    case 'artists':
      return t.library.sectionTitle.artists;
    case 'albums':
      return t.library.sectionTitle.albums;
    case 'tracks':
      return t.library.sectionTitle.tracks;
    case 'search':
      return t.library.sectionTitle.search;
    case 'library':
      return t.library.sectionTitle.library;
    case 'playlists':
      return t.library.sectionTitle.playlists;
    default:
      return t.library.sectionTitle.library;
  }
}

function scanningMessage(progress: ScanProgress, t: ReturnType<typeof useT>): string {
  const discovered = progress.discovered;
  const parsed = progress.parsed;
  if (discovered === 0) return t.scan.scanningFolder;
  if (parsed >= discovered) return t.scan.scannedCount(parsed);
  return t.scan.scanningLive(discovered, parsed);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function LibraryWorkspace(props: LibraryWorkspaceProps) {
  const t = useT();

  const {
    activeSection,
    scanStatus,
    scanProgress,
    artists,
    albums,
    tracks,
    searchQuery,
    selectedTrackId,
    error,
    heading,
    onSearchChange,
    onPlayTrack,
    onPlayAllShuffled,
    onQueueTrack,
    onRescan,
    onSelectArtist,
    onSelectAlbum,
  } = props;

  const isComplete = scanStatus === 'complete';
  const isError = scanStatus === 'error';
  const isEmpty = scanStatus === 'empty';
  // `idle` only shows for the brief moment before the server load kicks in —
  // render it as loading so the folder-picker era's welcome screen never flashes.
  const isLoading = scanStatus === 'scanning' || scanStatus === 'idle' || scanStatus === 'selecting';

  return (
    <div className={styles.workspace} data-testid="library-workspace">
      {/* Error state — full-width status panel with retry action. */}
      {isError ? (
        <StatusPanel
          kind="error"
          message={error ?? t.library.error.fallback}
          actionLabel={t.library.error.retryAction}
          onAction={onRescan}
        />
      ) : null}

      {/* Loading state — server library is being fetched. */}
      {isLoading ? <StatusPanel kind="loading" message={scanningMessage(scanProgress, t)} /> : null}

      {/* Empty: the server has no music. Offer a reload. */}
      {isEmpty ? (
        <div className={styles.workspaceEmpty} data-testid="library-empty-state">
          <EmptyState
            title={t.library.empty.folderEmptyTitle}
            hint={t.library.empty.folderEmptyHint}
            actionLabel={t.library.error.retryAction}
            onAction={onRescan}
          />
        </div>
      ) : null}

      {/* Complete state — search + section-specific content. */}
      {isComplete ? (
        <>
          <div className={styles.workspaceControls} data-testid="library-controls">
            <SearchBar
              searchQuery={searchQuery}
              onSearchChange={onSearchChange}
            />
          </div>

          <div className={styles.workspaceSectionBar}>
            <h2 className={styles.workspaceSectionTitle} data-testid="library-section-title">
              {heading && (activeSection === 'tracks' || activeSection === 'search')
                ? heading
                : sectionTitle(activeSection, t)}
            </h2>
            {onPlayAllShuffled !== undefined &&
            tracks.length > 0 &&
            (activeSection === 'tracks' ||
              activeSection === 'library' ||
              activeSection === 'search') ? (
              <Button
                variant="primary"
                onClick={onPlayAllShuffled}
                className={styles.workspacePlayAllButton ?? ''}
                data-testid="library-play-all-shuffle"
              >
                <Icon name="shuffle" size={16} aria-hidden />
                {t.library.playAllShuffle}
              </Button>
            ) : null}
          </div>

          <div className={styles.workspaceContent} data-testid="library-content">
            {activeSection === 'artists' ? (
              <ArtistGrid artists={artists} onSelectArtist={onSelectArtist} />
            ) : null}

            {activeSection === 'albums' ? (
              <AlbumGrid albums={albums} onSelectAlbum={onSelectAlbum} />
            ) : null}

            {activeSection === 'tracks' ||
            activeSection === 'library' ||
            activeSection === 'search' ? (
              <TrackTable
                tracks={tracks}
                {...(selectedTrackId !== undefined ? { selectedTrackId } : {})}
                onPlayTrack={onPlayTrack}
                {...(onQueueTrack !== undefined ? { onQueueTrack } : {})}
              />
            ) : null}

            {activeSection === 'playlists' ? (
              <div data-testid="library-playlists-placeholder">
                <EmptyState
                  title={t.library.empty.playlistsPlaceholderTitle}
                  hint={t.library.empty.playlistsPlaceholderHint}
                />
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default LibraryWorkspace;
