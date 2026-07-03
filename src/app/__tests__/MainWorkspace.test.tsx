import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../test/I18nTestProvider';
import { describe, expect, it } from 'vitest';
import type { AppSection } from '../../types/ui';
import MainWorkspace from '../MainWorkspace';

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

interface RenderOverrides {
  activeSection?: AppSection;
  libraryWorkspace?: React.ReactNode;
  playlistWorkspace?: React.ReactNode;
}

function renderWorkspace(overrides: RenderOverrides = {}) {
  return renderWithI18n(
    <MainWorkspace
      activeSection={overrides.activeSection ?? 'library'}
      libraryWorkspace={
        overrides.libraryWorkspace ?? (
          <div data-testid="library-workspace-node">Library</div>
        )
      }
      playlistWorkspace={
        overrides.playlistWorkspace ?? (
          <div data-testid="playlist-workspace-node">Playlists</div>
        )
      }
    />,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MainWorkspace', () => {
  it('renders the library workspace for the default "library" section', () => {
    renderWorkspace({ activeSection: 'library' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('library');
    expect(root.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('renders the library workspace for the "artists" section', () => {
    renderWorkspace({ activeSection: 'artists' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('artists');
    expect(root.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('renders the library workspace for the "albums" section', () => {
    renderWorkspace({ activeSection: 'albums' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('albums');
    expect(root.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('renders the library workspace for the "tracks" section', () => {
    renderWorkspace({ activeSection: 'tracks' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('tracks');
    expect(root.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('renders the library workspace for the "search" section', () => {
    renderWorkspace({ activeSection: 'search' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('search');
    expect(root.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('renders the playlist workspace for the "playlists" section', () => {
    renderWorkspace({ activeSection: 'playlists' });

    const root = screen.getByTestId('main-workspace');
    expect(root.getAttribute('data-section')).toBe('playlists');
    expect(root.getAttribute('data-surface')).toBe('playlists');
    expect(screen.getByTestId('playlist-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('library-workspace-node')).toBeNull();
  });

  it('re-renders the matching workspace when activeSection changes', () => {
    const { rerender } = renderWorkspace({ activeSection: 'library' });
    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();

    rerender(
      <MainWorkspace
        activeSection="playlists"
        libraryWorkspace={<div data-testid="library-workspace-node">Library</div>}
        playlistWorkspace={<div data-testid="playlist-workspace-node">Playlists</div>}
      />,
    );

    expect(screen.getByTestId('playlist-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('library-workspace-node')).toBeNull();

    rerender(
      <MainWorkspace
        activeSection="artists"
        libraryWorkspace={<div data-testid="library-workspace-node">Library</div>}
        playlistWorkspace={<div data-testid="playlist-workspace-node">Playlists</div>}
      />,
    );

    expect(screen.getByTestId('library-workspace-node')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace-node')).toBeNull();
  });

  it('passes complex React children through to the rendered workspace', () => {
    const { rerender, unmount } = renderWorkspace({
      activeSection: 'library',
      libraryWorkspace: (
        <div data-testid="library-workspace-node">
          <h1>Library</h1>
          <ul>
            <li>Track A</li>
            <li>Track B</li>
          </ul>
        </div>
      ),
      playlistWorkspace: (
        <div data-testid="playlist-workspace-node">
          <h1>Playlists</h1>
          <p>Pick a playlist</p>
        </div>
      ),
    });

    expect(screen.getByRole('heading')).toHaveTextContent(/library/i);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    // Now switch to playlists and verify the new children render.
    rerender(
      <MainWorkspace
        activeSection="playlists"
        libraryWorkspace={
          <div data-testid="library-workspace-node">
            <h1>Library</h1>
            <ul>
              <li>Track A</li>
              <li>Track B</li>
            </ul>
          </div>
        }
        playlistWorkspace={
          <div data-testid="playlist-workspace-node">
            <h1>Playlists</h1>
            <p>Pick a playlist</p>
          </div>
        }
      />,
    );

    expect(screen.getByRole('heading')).toHaveTextContent(/playlists/i);
    expect(screen.getByText(/pick a playlist/i)).toBeInTheDocument();

    unmount();
  });
});