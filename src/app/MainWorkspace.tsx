import type { ReactNode } from 'react';
import type { AppSection } from '../types/ui';
import UploadWorkspace from '../features/uploads/UploadPanel';
import styles from './MainWorkspace.module.css';

/**
 * MainWorkspace — the section-routing layer for the center column.
 *
 * Pure prop-driven. The parent (`useAppController` in PR-8b) builds the
 * `libraryWorkspace` and `playlistWorkspace` prop nodes and decides which
 * one to surface based on `activeSection`. This component just renders
 * the chosen node inside a scrollable container.
 *
 * Routing rules (matched against `AppSection`):
 *
 *   - 'playlists' → playlistWorkspace
 *   - 'artists'   → libraryWorkspace (ArtistGrid + the source picker)
 *   - 'albums'    → libraryWorkspace (AlbumGrid + the source picker)
 *   - 'tracks'    → libraryWorkspace (TrackTable + the source picker)
 *   - 'library'   → libraryWorkspace (TrackTable, "all tracks" view)
 *   - 'search'    → libraryWorkspace (TrackTable, filtered by query)
 *
 * The playlist section always renders `playlistWorkspace` so a click on
 * the Playlists nav item opens the playlist editor. Every other section
 * delegates to the library surface, which already shows the matching
 * grid/table based on `activeSection`.
 *
 * No local state.
 */
export interface MainWorkspaceProps {
  /** The currently active AppSection — drives which workspace to show. */
  activeSection: AppSection;
  /** Pre-built library workspace node (LibraryWorkspace, fully wired by parent). */
  libraryWorkspace: ReactNode;
  /** Pre-built playlist workspace node (PlaylistWorkspace, fully wired by parent). */
  playlistWorkspace: ReactNode;
}

function MainWorkspace({ activeSection, libraryWorkspace, playlistWorkspace }: MainWorkspaceProps) {
  const isPlaylistSection = activeSection === 'playlists';
  const isUploadsSection = activeSection === 'uploads';
  const surface = isUploadsSection ? 'uploads' : isPlaylistSection ? 'playlists' : 'library';
  const node = isUploadsSection ? (
    <UploadWorkspace />
  ) : isPlaylistSection ? (
    playlistWorkspace
  ) : (
    libraryWorkspace
  );

  return (
    <div
      className={styles.workspace}
      data-testid="main-workspace"
      data-section={activeSection}
      data-surface={surface}
    >
      {/* Keyed by surface so switching sections remounts the wrapper and
          plays the enter animation (see `.sectionEnter`). Keyed by surface —
          not section — so intra-library switches (albums → artists) that
          share the workspace node don't remount the whole library tree. */}
      <div key={surface} className={`${styles.sectionEnter} anim-rise-in`}>
        {node}
      </div>
    </div>
  );
}

export default MainWorkspace;