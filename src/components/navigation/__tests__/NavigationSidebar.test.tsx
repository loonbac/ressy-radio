import {render, screen, within} from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { PlaylistSummary, ScanState } from '../../../types/ui';
import NavigationSidebar from '../NavigationSidebar';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'pl-1', name: 'Loon Favorites', trackCount: 12, updatedAt: 1700000000000 },
  { id: 'pl-2', name: 'Late Night', trackCount: 1, updatedAt: 1700000001000 },
  { id: 'pl-3', name: 'Sunday Drives', trackCount: 28, updatedAt: 1700000002000 },
];

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

interface RenderOverrides {
  activeSection?: 'library' | 'artists' | 'albums' | 'tracks' | 'playlists' | 'search';
  playlists?: PlaylistSummary[];
  scanStatus?: ScanState;
  sourceLabel?: string;
  onNavigate?: (section: 'library' | 'artists' | 'albums' | 'tracks' | 'playlists' | 'search') => void;
  onSelectPlaylist?: (playlistId: string) => void;
  onCreatePlaylist?: () => void;
  onSelectSource?: () => void;
  onRescan?: () => void;
  djSection?: React.ReactNode;
}

function renderSidebar(overrides: RenderOverrides = {}) {
  const callbacks = {
    onNavigate: vi.fn(),
    onSelectPlaylist: vi.fn(),
    onCreatePlaylist: vi.fn(),
    onSelectSource: vi.fn(),
    onRescan: vi.fn(),
  };
  const finalCallbacks = { ...callbacks, ...overrides };
  const props = {
    activeSection: 'library' as const,
    playlists: PLAYLISTS,
    scanStatus: 'idle' as ScanState,
    ...overrides,
  };

  const result = renderWithI18n(<NavigationSidebar {...props} {...finalCallbacks} />);
  return { ...result, callbacks: finalCallbacks };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('NavigationSidebar', () => {
  it('renders all four navigation sections with their icons', () => {
    renderSidebar();

    const nav = screen.getByTestId('navigation-sidebar-nav');
    const items = within(nav).getAllByTestId('navigation-sidebar-item');

    expect(items).toHaveLength(4);

    const sections = items.map((item) => item.getAttribute('data-section'));
    expect(sections).toEqual(['library', 'artists', 'albums', 'playlists']);

    // Each item renders an inline-SVG icon glyph + label. We assert the
    // SVG by `data-icon` (exposed by `<Icon />`) so the test stays
    // independent of the actual path geometry, and the label by text.
    expect(within(items[0]!).getByText('Library')).toBeInTheDocument();
    expect(items[0]!.querySelector('svg[data-icon="library"]')).not.toBeNull();
    expect(within(items[1]!).getByText('Artists')).toBeInTheDocument();
    expect(items[1]!.querySelector('svg[data-icon="artist"]')).not.toBeNull();
    expect(within(items[2]!).getByText('Albums')).toBeInTheDocument();
    expect(items[2]!.querySelector('svg[data-icon="album"]')).not.toBeNull();
    expect(within(items[3]!).getByText('Playlists')).toBeInTheDocument();
    expect(items[3]!.querySelector('svg[data-icon="playlist"]')).not.toBeNull();
  });

  it('highlights the active section with the cyan modifier + aria-current', () => {
    renderSidebar({ activeSection: 'albums' });

    const items = screen.getAllByTestId('navigation-sidebar-item');

    const libraryItem = items.find((el) => el.getAttribute('data-section') === 'library');
    const albumsItem = items.find((el) => el.getAttribute('data-section') === 'albums');
    expect(libraryItem).toBeDefined();
    expect(albumsItem).toBeDefined();

    expect(libraryItem!.getAttribute('data-active')).toBe('false');
    expect(albumsItem!.getAttribute('data-active')).toBe('true');

    // Active item carries the "navItemActive" CSS-module class; we don't
    // import the module here, so we check that the className differs from
    // the inactive item instead of asserting the literal hash.
    expect(albumsItem!.className).not.toEqual(libraryItem!.className);
    expect(albumsItem!.className.length).toBeGreaterThan(libraryItem!.className.length);

    // ARIA: the active item is marked current.
    expect(albumsItem!.getAttribute('aria-current')).toBe('page');
    expect(libraryItem!.getAttribute('aria-current')).toBeNull();
  });

  it('renders the playlist list with one row per playlist + count badge', () => {
    renderSidebar();

    const rows = screen.getAllByTestId('navigation-sidebar-playlist-row');
    expect(rows).toHaveLength(PLAYLISTS.length);

    // Playlist names render and the count badge reflects each track count.
    expect(screen.getByText('Loon Favorites')).toBeInTheDocument();
    expect(screen.getByText('Late Night')).toBeInTheDocument();
    expect(screen.getByText('Sunday Drives')).toBeInTheDocument();

    // Singular vs plural track-count labels.
    const row = rows.find((el) => el.getAttribute('data-playlist-id') === 'pl-1');
    expect(row).toBeDefined();
    expect(within(row!).getByText('12 tracks')).toBeInTheDocument();

    const lateNightRow = rows.find((el) => el.getAttribute('data-playlist-id') === 'pl-2');
    expect(lateNightRow).toBeDefined();
    expect(within(lateNightRow!).getByText('1 track')).toBeInTheDocument();

    // Section header shows the playlist count.
    expect(screen.getByTestId('navigation-sidebar-playlist-count')).toHaveTextContent('3');
  });

  it('renders the empty-playlist placeholder when no playlists exist', () => {
    renderSidebar({ playlists: [] });

    expect(screen.getByTestId('navigation-sidebar-playlist-empty')).toBeInTheDocument();
    expect(screen.queryAllByTestId('navigation-sidebar-playlist-row')).toHaveLength(0);
    expect(screen.getByTestId('navigation-sidebar-playlist-count')).toHaveTextContent('0');
  });

  it('fires onNavigate with the clicked section id when a nav item is activated', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ onNavigate });

    const navItems = screen.getAllByTestId('navigation-sidebar-item');
    const artistsItem = navItems.find((el) => el.getAttribute('data-section') === 'artists');
    expect(artistsItem).toBeDefined();

    await user.click(artistsItem!);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('artists');
  });

  it('also fires onNavigate on Enter key activation (keyboard a11y)', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ onNavigate });

    const albumsItem = screen
      .getAllByTestId('navigation-sidebar-item')
      .find((el) => el.getAttribute('data-section') === 'albums');
    expect(albumsItem).toBeDefined();
    albumsItem!.focus();

    await user.keyboard('{Enter}');
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('albums');
  });

  it('fires onSelectPlaylist with the clicked playlist id', async () => {
    const onSelectPlaylist = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ onSelectPlaylist });

    const row = screen
      .getAllByTestId('navigation-sidebar-playlist-row')
      .find((el) => el.getAttribute('data-playlist-id') === 'pl-2');
    expect(row).toBeDefined();

    await user.click(row!);
    expect(onSelectPlaylist).toHaveBeenCalledTimes(1);
    expect(onSelectPlaylist).toHaveBeenCalledWith('pl-2');
  });

  it('highlights the playlist list while activeSection === "playlists"', () => {
    renderSidebar({ activeSection: 'playlists' });

    const rows = screen.getAllByTestId('navigation-sidebar-playlist-row');
    for (const row of rows) {
      expect(row.getAttribute('data-active')).toBe('true');
    }

    const playlistsItem = screen
      .getAllByTestId('navigation-sidebar-item')
      .find((el) => el.getAttribute('data-section') === 'playlists');
    expect(playlistsItem).toBeDefined();
    expect(playlistsItem!.getAttribute('data-active')).toBe('true');
  });

  it('shows the source label inside SourcePicker when provided', () => {
    renderSidebar({ sourceLabel: 'My FLAC Library' });

    // SourcePicker renders the label verbatim in its label area; verify the
    // testid and the copy are both present.
    expect(screen.getByTestId('source-picker')).toBeInTheDocument();
    expect(screen.getByText('My FLAC Library')).toBeInTheDocument();

    // Rescan is offered when a source is set.
    expect(screen.getByRole('button', { name: /rescan library source/i })).toBeInTheDocument();
  });

  it('shows "No folder selected" + Select Source when no sourceLabel is provided', () => {
    renderSidebar({});

    expect(screen.getByText(/no folder selected/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /select library source folder/i }),
    ).toBeInTheDocument();
  });

  it('fires onCreatePlaylist when the "New Playlist" footer button is clicked', async () => {
    const onCreatePlaylist = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ onCreatePlaylist });

    const button = screen.getByTestId('navigation-sidebar-new-playlist');
    expect(button).toHaveTextContent(/new playlist/i);

    await user.click(button);
    expect(onCreatePlaylist).toHaveBeenCalledTimes(1);
  });

  it('wires the SourcePicker Select Source / Rescan buttons to the right callbacks', async () => {
    const onSelectSource = vi.fn();
    const onRescan = vi.fn();
    const user = userEvent.setup();
    renderSidebar({ sourceLabel: 'Some Library', onSelectSource, onRescan });

    await user.click(screen.getByRole('button', { name: /rescan library source/i }));
    expect(onRescan).toHaveBeenCalledTimes(1);

    // Switch to "no source" mode and verify Select Source wires correctly.
    renderSidebar({ onSelectSource, onRescan });
    await user.click(screen.getByRole('button', { name: /select library source folder/i }));
    expect(onSelectSource).toHaveBeenCalledTimes(1);
  });

  it('surfaces the scan status through the SourcePicker status pill only', () => {
    // The sidebar footer used to render an additional `scan-badge` next to
    // the SourcePicker; that duplicate indicator was removed in the
    // post-PR-9 visual fix. The SourcePicker is the single source of
    // truth for scan status — its inline pill must reflect the same
    // `scanning` state the workspace's StatusPanel does.
    renderSidebar({ scanStatus: 'scanning' });

    expect(screen.getByTestId('source-picker-status')).toHaveTextContent(/scanning/i);
    expect(screen.getByTestId('source-picker-spinner')).toBeInTheDocument();

    // The old sidebar scan badge must NOT be rendered anymore.
    expect(screen.queryByTestId('navigation-sidebar-scan-badge')).toBeNull();
    expect(screen.queryByTestId('navigation-sidebar-scan-spinner')).toBeNull();
  });

  it('surfaces scanStatus="error" through the SourcePicker status pill', () => {
    renderSidebar({ scanStatus: 'error' });

    expect(screen.getByTestId('source-picker-status')).toHaveTextContent(/scan failed/i);

    // No sidebar-only scan badge in the new layout.
    expect(screen.queryByTestId('navigation-sidebar-scan-badge')).toBeNull();
    expect(screen.queryByTestId('navigation-sidebar-scan-spinner')).toBeNull();
  });

  // -----------------------------------------------------------------------
  // djSection slot (PR-5)
  // -----------------------------------------------------------------------

  it('does not render the djSection slot when no slot is provided', () => {
    renderSidebar();
    expect(screen.queryByTestId('navigation-sidebar-dj-section')).toBeNull();
  });

  it('renders the djSection slot between the playlist list and the footer', () => {
    const djSlot = (
      <div data-testid="dj-slot-mock">
        <span data-testid="dj-slot-label">DJ Slot</span>
      </div>
    );
    renderSidebar({ djSection: djSlot });

    const slot = screen.getByTestId('navigation-sidebar-dj-section');
    expect(slot).toBeInTheDocument();
    expect(within(slot).getByTestId('dj-slot-mock')).toBeInTheDocument();
    expect(within(slot).getByTestId('dj-slot-label')).toHaveTextContent('DJ Slot');

    // The slot must be visually between the playlists section and the
    // sidebar footer. The DOM order check (playlists-section → dj-slot →
    // footer) is the strongest assertion available in jsdom.
    const sidebar = screen.getByTestId('navigation-sidebar');
    const playlists = screen.getByTestId('navigation-sidebar-playlists-section');
    const footer = screen.getByTestId('navigation-sidebar-footer');
    expect(
      sidebar.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      playlists.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      slot.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});