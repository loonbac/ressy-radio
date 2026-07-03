import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlaylistSummary, TrackViewModel } from '../../../../types/ui';
import PlaylistWorkspace from '../PlaylistWorkspace';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeTrackFile(): File {
  return new File(['fake-bytes'], 'track.flac', { type: 'audio/flac' });
}

const ARTWORK = {
  objectUrl: 'blob:test-playlist-artwork',
  width: 320,
  height: 320,
  source: 'embedded' as const,
};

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
    title: 'An Eagle in Your Mind',
    artists: ['Boards of Canada'],
    album: 'Music Has the Right to Children',
    durationSeconds: 387,
    fileRef: {
      kind: 'file',
      file: makeTrackFile(),
      relativePath: 'Boards of Canada/MHTRTC/02 - An Eagle in Your Mind.flac',
      size: 12345,
      lastModified: 1700000001000,
    },
  },
  {
    id: 'track-3',
    title: 'Archangel',
    artists: ['Burial'],
    album: 'Untrue',
    durationSeconds: 272,
    fileRef: {
      kind: 'file',
      file: makeTrackFile(),
      relativePath: 'Burial/Untrue/01 - Archangel.flac',
      size: 12345,
      lastModified: 1700000002000,
    },
  },
];

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'pl-1', name: 'Loon Favorites', trackCount: 2, updatedAt: 1000 },
  { id: 'pl-2', name: 'Late Night', trackCount: 1, updatedAt: 2000 },
];

const SELECTED_PLAYLIST = {
  id: 'pl-1',
  name: 'Loon Favorites',
  tracks: [TRACKS[0]!, TRACKS[1]!],
};

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

interface RenderOverrides {
  selectedPlaylist?: { id: string; name: string; tracks: TrackViewModel[] };
  playlists?: PlaylistSummary[];
  onCreate?: (name: string) => void;
  onRename?: (playlistId: string, name: string) => void;
  onDelete?: (playlistId: string) => void;
  onAddTracks?: (playlistId: string, trackIds: string[]) => void;
  onRemoveTrack?: (playlistId: string, trackId: string) => void;
  onReorder?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onPlayPlaylist?: (playlistId: string) => void;
}

function renderWorkspace(overrides: RenderOverrides = {}) {
  const props = {
    playlists: PLAYLISTS,
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onAddTracks: vi.fn(),
    onRemoveTrack: vi.fn(),
    onReorder: vi.fn(),
    onPlayPlaylist: vi.fn(),
    ...overrides,
  };

  // The callback overrides need to be vi.fn() instances for assertions;
  // reconstruct with the overrides so callers can inject mocks.
  const finalProps = {
    ...props,
    onCreate: overrides.onCreate ?? props.onCreate,
    onRename: overrides.onRename ?? props.onRename,
    onDelete: overrides.onDelete ?? props.onDelete,
    onAddTracks: overrides.onAddTracks ?? props.onAddTracks,
    onRemoveTrack: overrides.onRemoveTrack ?? props.onRemoveTrack,
    onReorder: overrides.onReorder ?? props.onReorder,
    onPlayPlaylist: overrides.onPlayPlaylist ?? props.onPlayPlaylist,
  };

  return { ...renderWithI18n(<PlaylistWorkspace {...finalProps} />), props: finalProps };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PlaylistWorkspace', () => {
  it('shows EmptyState when no playlist is selected', () => {
    renderWorkspace();

    expect(screen.getByTestId('playlist-main-empty')).toBeInTheDocument();
    expect(screen.getByText(/pick a playlist/i)).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-editor')).toBeNull();
    // The Play / Delete action row should not render when no playlist is selected.
    expect(screen.queryByTestId('playlist-actions')).toBeNull();
  });

  it('shows the playlist list with items', () => {
    renderWorkspace();

    expect(screen.getByTestId('playlist-list')).toBeInTheDocument();
    const items = screen.getAllByTestId('playlist-list-item');
    expect(items).toHaveLength(PLAYLISTS.length);

    // Each item shows the name + a track count badge.
    expect(screen.getByText('Loon Favorites')).toBeInTheDocument();
    expect(screen.getByText('Late Night')).toBeInTheDocument();
    expect(screen.getByText('2 tracks')).toBeInTheDocument();
    expect(screen.getByText('1 track')).toBeInTheDocument();
  });

  it('shows the playlist editor when a playlist is selected', () => {
    renderWorkspace({ selectedPlaylist: SELECTED_PLAYLIST });

    expect(screen.queryByTestId('playlist-main-empty')).toBeNull();
    expect(screen.getByTestId('playlist-editor')).toBeInTheDocument();
    expect(screen.getByTestId('playlist-name-display')).toHaveTextContent('Loon Favorites');

    // The editor renders one row per track.
    const rows = screen.getAllByTestId('playlist-editor-row');
    expect(rows).toHaveLength(SELECTED_PLAYLIST.tracks.length);

    // Action row (Play / Delete) is visible when a playlist is selected.
    expect(screen.getByTestId('playlist-actions')).toBeInTheDocument();
    expect(screen.getByTestId('playlist-play-button')).toBeInTheDocument();
    expect(screen.getByTestId('playlist-delete-button')).toBeInTheDocument();
  });

  it('fires onCreate when the Create button is clicked after typing a name', async () => {
    const onCreate = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({ onCreate });

    const input = screen.getByTestId('playlist-create-input');
    await user.type(input, 'Morning Routine');

    const createBtn = screen.getByTestId('playlist-create-button');
    await user.click(createBtn);

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith('Morning Routine');
    // Input clears after a successful create.
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('fires onRemoveTrack when the editor row Remove button is clicked', async () => {
    const onRemoveTrack = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      selectedPlaylist: SELECTED_PLAYLIST,
      onRemoveTrack,
    });

    const removeButtons = screen.getAllByTestId('playlist-row-remove');
    expect(removeButtons).toHaveLength(SELECTED_PLAYLIST.tracks.length);

    // Click the second track's Remove button.
    await user.click(removeButtons[1]!);

    expect(onRemoveTrack).toHaveBeenCalledTimes(1);
    expect(onRemoveTrack).toHaveBeenCalledWith('pl-1', 'track-2');
  });

  it('fires onPlayPlaylist when the Play button is clicked', async () => {
    const onPlayPlaylist = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      selectedPlaylist: SELECTED_PLAYLIST,
      onPlayPlaylist,
    });

    await user.click(screen.getByTestId('playlist-play-button'));

    expect(onPlayPlaylist).toHaveBeenCalledTimes(1);
    expect(onPlayPlaylist).toHaveBeenCalledWith('pl-1');
  });

  it('fires onDelete when the Delete button is clicked and confirmed', async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    renderWorkspace({
      selectedPlaylist: SELECTED_PLAYLIST,
      onDelete,
    });

    // First click: switches to confirm/cancel pair (no delete yet).
    await user.click(screen.getByTestId('playlist-delete-button'));
    expect(onDelete).not.toHaveBeenCalled();

    // Confirm button should now be visible.
    const confirmBtn = screen.getByTestId('playlist-delete-confirm');
    expect(confirmBtn).toBeInTheDocument();
    expect(screen.getByTestId('playlist-delete-cancel')).toBeInTheDocument();

    // Click confirm: fires onDelete.
    await user.click(confirmBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith('pl-1');
  });
});