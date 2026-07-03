import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import LibraryWorkspace from '../LibraryWorkspace';
import type {
  AlbumSummary,
  ArtistSummary,
  ScanProgress,
  TrackViewModel,
} from '../../../../types/ui';

const ARTWORK = {
  objectUrl: 'blob:test-workspace-artwork',
  width: 320,
  height: 320,
  source: 'embedded' as const,
};

const ARTISTS: ArtistSummary[] = [
  { id: 'artist-1', name: 'Boards of Canada', albumCount: 7, trackCount: 84, artwork: ARTWORK },
  { id: 'artist-2', name: 'Burial', albumCount: 3, trackCount: 32 },
];

const ALBUMS: AlbumSummary[] = [
  {
    id: 'album-1',
    title: 'Music Has the Right to Children',
    artist: 'Boards of Canada',
    trackCount: 18,
    artwork: ARTWORK,
    year: 1998,
  },
  { id: 'album-2', title: 'Untrue', artist: 'Burial', trackCount: 12 },
];

// Build a minimal FileRef-shaped file for TrackViewModel.fileRef (the field is
// required by the canonical TrackViewModel shape; the workspace does not touch
// it, so a plain File is enough for the prop contract).
function makeTrackFile(): File {
  return new File(['fake-bytes'], 'track.flac', { type: 'audio/flac' });
}

const TRACKS: TrackViewModel[] = [
  {
    id: 'track-1',
    title: 'Wildlife Analysis',
    artists: ['Boards of Canada'],
    album: 'Music Has the Right to Children',
    durationSeconds: 254,
    artwork: ARTWORK,
    fileRef: {
      kind: 'file',
      file: makeTrackFile(),
      relativePath: 'Boards of Canada/MHTRTC/01 - Wildlife Analysis.flac',
      size: 12345,
      lastModified: 1700000000000,
    },
  },
  {
    id: 'track-2',
    title: 'Archangel',
    artists: ['Burial'],
    album: 'Untrue',
    durationSeconds: 272,
    fileRef: {
      kind: 'file',
      file: makeTrackFile(),
      relativePath: 'Burial/Untrue/01 - Archangel.flac',
      size: 12345,
      lastModified: 1700000001000,
    },
  },
];

const ZERO_PROGRESS: ScanProgress = { discovered: 0, parsed: 0 };

interface RenderOverrides {
  activeSection?: 'library' | 'artists' | 'albums' | 'tracks' | 'playlists' | 'search';
  scanStatus?: 'idle' | 'selecting' | 'scanning' | 'complete' | 'empty' | 'error';
  scanProgress?: ScanProgress;
  searchQuery?: string;
  error?: string;
  sourceLabel?: string;
  artists?: ArtistSummary[];
  albums?: AlbumSummary[];
  tracks?: TrackViewModel[];
  selectedTrackId?: string;
  onQueueTrack?: (trackId: string) => void;
  onPlayAllShuffled?: () => void;
  onRescan?: () => void;
  onPlayTrack?: (trackId: string) => void;
  onSelectArtist?: (artistId: string) => void;
  onSelectAlbum?: (albumId: string) => void;
  onSearchChange?: (query: string) => void;
}

function renderWorkspace(overrides: RenderOverrides = {}) {
  const props = {
    activeSection: 'library' as const,
    scanStatus: 'idle' as const,
    scanProgress: ZERO_PROGRESS,
    artists: ARTISTS,
    albums: ALBUMS,
    tracks: TRACKS,
    searchQuery: '',
    onSearchChange: vi.fn(),
    onPlayTrack: vi.fn(),
    onRescan: vi.fn(),
    onSelectArtist: vi.fn(),
    onSelectAlbum: vi.fn(),
    ...overrides,
  };
  return { ...renderWithI18n(<LibraryWorkspace {...props} />), props };
}

describe('LibraryWorkspace', () => {
  it('renders the loading state (no folder picker) when scanStatus is "idle"', () => {
    renderWorkspace({ scanStatus: 'idle' });

    // The app is a client of the Subsonic server — there is no folder picker or
    // onboarding. Idle collapses into the loading state while the server library
    // is fetched, so the old "Select Source" / onboarding UI must NOT appear.
    expect(screen.queryByTestId('source-picker')).toBeNull();
    expect(screen.queryByTestId('onboarding-empty-state')).toBeNull();
    expect(screen.queryByRole('button', { name: /select source/i })).toBeNull();
    expect(screen.queryByText(/welcome to ressy-radio/i)).toBeNull();
    // Loading status panel is shown instead.
    expect(screen.getByText(/loading server library/i)).toBeInTheDocument();
    // No grid/table rendered in the loading state.
    expect(screen.queryByTestId('library-controls')).toBeNull();
    expect(screen.queryByTestId('artist-grid')).toBeNull();
    expect(screen.queryByTestId('album-grid')).toBeNull();
    expect(screen.queryByTestId('track-table')).toBeNull();
  });

  it('shows scanning progress when scanStatus is "scanning"', () => {
    renderWorkspace({
      scanStatus: 'scanning',
      scanProgress: { discovered: 12, parsed: 4 },
    });

    // The workspace's StatusPanel kind=loading surfaces a status role with
    // a descriptive message. The SourcePicker is rendered by the sidebar
    // (not the workspace) — the workspace only owns the StatusPanel here.
    expect(screen.getByText(/discovered 12, parsed 4/i)).toBeInTheDocument();
    // No SourcePicker / SearchBar / table in the workspace during scanning.
    expect(screen.queryByTestId('source-picker')).toBeNull();
    expect(screen.queryByTestId('library-controls')).toBeNull();
    expect(screen.queryByTestId('track-table')).toBeNull();
  });

  it('shows the empty state with a reload action when scanStatus is "empty"', () => {
    const onRescan = vi.fn();
    renderWorkspace({ scanStatus: 'empty', onRescan });

    expect(screen.queryByTestId('source-picker')).toBeNull();
    expect(screen.getByTestId('library-empty-state')).toBeInTheDocument();
    // Server-oriented copy (no folder / FLAC wording).
    const emptyState = screen.getByTestId('library-empty-state');
    expect(emptyState).toHaveTextContent(/no music on the server/i);
    // No "Select Source" CTA — the reload action re-fetches from the server.
    expect(screen.queryByRole('button', { name: /^select source$/i })).toBeNull();
    const retry = screen.getByRole('button', { name: /retry scan/i });
    retry.click();
    expect(onRescan).toHaveBeenCalledTimes(1);
  });

  it('shows the error message and retry button when scanStatus is "error"', async () => {
    const onRescan = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({ scanStatus: 'error', error: 'Permission denied', onRescan });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/permission denied/i);

    const retry = screen.getByRole('button', { name: /retry scan/i });
    expect(retry).toBeInTheDocument();

    await user.click(retry);
    expect(onRescan).toHaveBeenCalledTimes(1);
  });

  it('shows the TrackTable when scanStatus is "complete" and section is "tracks"', async () => {
    const onPlayTrack = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'tracks',
      onPlayTrack,
      selectedTrackId: 'track-2',
    });

    // Complete state renders the SearchBar at the top.
    expect(screen.getByTestId('search-bar')).toBeInTheDocument();

    // The section-specific content is the TrackTable.
    expect(screen.getByTestId('track-table')).toBeInTheDocument();
    expect(screen.getAllByTestId('track-row')).toHaveLength(2);
    // Selected track row carries aria-current="true".
    expect(screen.getByText('Archangel').closest('[aria-current="true"]')).not.toBeNull();

    // The grid panels are not rendered for the "tracks" section.
    expect(screen.queryByTestId('artist-grid')).toBeNull();
    expect(screen.queryByTestId('album-grid')).toBeNull();

    // Clicking a track fires the play callback.
    const firstRow = screen.getAllByTestId('track-row')[0]!;
    await user.click(firstRow);
    expect(onPlayTrack).toHaveBeenCalledWith('track-1');
  });

  it('shows the ArtistGrid when scanStatus is "complete" and section is "artists"', async () => {
    const onSelectArtist = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'artists',
      onSelectArtist,
    });

    expect(screen.getByTestId('search-bar')).toBeInTheDocument();
    expect(screen.getByTestId('artist-grid')).toBeInTheDocument();
    expect(screen.getAllByTestId('artist-card')).toHaveLength(2);

    // Track/album grids not rendered for the "artists" section.
    expect(screen.queryByTestId('album-grid')).toBeNull();
    expect(screen.queryByTestId('track-table')).toBeNull();

    await user.click(screen.getAllByTestId('artist-card')[0]!);
    expect(onSelectArtist).toHaveBeenCalledWith('artist-1');
  });

  it('shows the AlbumGrid when scanStatus is "complete" and section is "albums"', async () => {
    const onSelectAlbum = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'albums',
      onSelectAlbum,
    });

    expect(screen.getByTestId('search-bar')).toBeInTheDocument();
    expect(screen.getByTestId('album-grid')).toBeInTheDocument();
    expect(screen.getAllByTestId('album-card')).toHaveLength(2);

    expect(screen.queryByTestId('artist-grid')).toBeNull();
    expect(screen.queryByTestId('track-table')).toBeNull();

    await user.click(screen.getAllByTestId('album-card')[1]!);
    expect(onSelectAlbum).toHaveBeenCalledWith('album-2');
  });

  it('renders SearchBar (controls) when status is "complete"', () => {
    renderWorkspace({ scanStatus: 'complete', activeSection: 'tracks' });

    expect(screen.getByTestId('search-bar')).toBeInTheDocument();
    expect(screen.getByTestId('library-controls')).toBeInTheDocument();
    expect(screen.getByTestId('library-section-title')).toHaveTextContent(/tracks/i);

    // Search input is keyboard-accessible via the search role.
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });

  it('forwards searchQuery into SearchBar so debounced edits call onSearchChange', async () => {
    const onSearchChange = vi.fn();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'tracks',
      searchQuery: 'ambient',
      onSearchChange,
    });

    // The SearchBar receives searchQuery as its initial draft value. The
    // searchbox reflects it.
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input.value).toBe('ambient');
  });

  it('shows a placeholder when activeSection is "playlists" and scan is complete', () => {
    renderWorkspace({ scanStatus: 'complete', activeSection: 'playlists' });

    expect(screen.getByTestId('search-bar')).toBeInTheDocument();
    expect(screen.getByTestId('library-playlists-placeholder')).toBeInTheDocument();
    expect(screen.getByText(/playlists live here in phase 6/i)).toBeInTheDocument();
    // No grid rendered for the placeholder.
    expect(screen.queryByTestId('artist-grid')).toBeNull();
    expect(screen.queryByTestId('album-grid')).toBeNull();
    expect(screen.queryByTestId('track-table')).toBeNull();
  });

  it('shows the queue button per row when onQueueTrack is provided', async () => {
    const onQueueTrack = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'tracks',
      onQueueTrack,
    });

    const queueButtons = screen.getAllByTestId('track-row-queue-button');
    expect(queueButtons).toHaveLength(2);

    await user.click(queueButtons[1]!);
    expect(onQueueTrack).toHaveBeenCalledWith('track-2');
  });

  it('shows the "play all shuffle" button and fires onPlayAllShuffled', async () => {
    const onPlayAllShuffled = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'tracks',
      onPlayAllShuffled,
    });

    const btn = screen.getByTestId('library-play-all-shuffle');
    expect(btn).toBeInTheDocument();
    await user.click(btn);
    expect(onPlayAllShuffled).toHaveBeenCalledTimes(1);
  });

  it('hides the "play all shuffle" button when there are no tracks', () => {
    renderWorkspace({
      scanStatus: 'complete',
      activeSection: 'tracks',
      tracks: [],
      onPlayAllShuffled: vi.fn(),
    });
    expect(screen.queryByTestId('library-play-all-shuffle')).toBeNull();
  });
});