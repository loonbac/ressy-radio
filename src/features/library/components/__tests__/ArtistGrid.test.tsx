import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArtworkRef } from '../../../../types/music';
import ArtistGrid from '../ArtistGrid';

const ARTWORK: ArtworkRef = {
  objectUrl: 'blob:test-artwork',
  width: 320,
  height: 320,
  source: 'embedded',
};

const ARTISTS = [
  {
    id: 'artist-1',
    name: 'Boards of Canada',
    albumCount: 7,
    trackCount: 84,
    artwork: ARTWORK,
  },
  {
    id: 'artist-2',
    name: 'Burial',
    albumCount: 3,
    trackCount: 32,
  },
];

describe('ArtistGrid', () => {
  it('renders one card per artist', () => {
    renderWithI18n(<ArtistGrid artists={ARTISTS} onSelectArtist={vi.fn()} />);

    const cards = screen.getAllByTestId('artist-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByText('Boards of Canada')).toBeInTheDocument();
    expect(screen.getByText('Burial')).toBeInTheDocument();
  });

  it('formats album + track counts with correct singular/plural', () => {
    renderWithI18n(
      <ArtistGrid
        artists={[
          { id: 'a', name: 'Solo Artist', albumCount: 1, trackCount: 1 },
          { id: 'b', name: 'Group', albumCount: 2, trackCount: 3 },
        ]}
        onSelectArtist={vi.fn()}
      />,
    );

    expect(screen.getByText(/1 album · 1 track/)).toBeInTheDocument();
    expect(screen.getByText(/2 albums · 3 tracks/)).toBeInTheDocument();
  });

  it('calls onSelectArtist with the clicked artist id', async () => {
    const onSelectArtist = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(<ArtistGrid artists={ARTISTS} onSelectArtist={onSelectArtist} />);

    const cards = screen.getAllByTestId('artist-card');
    await user.click(cards[0]!);

    expect(onSelectArtist).toHaveBeenCalledTimes(1);
    expect(onSelectArtist).toHaveBeenCalledWith('artist-1');
  });

  it('shows the EmptyState when no artists are provided', () => {
    renderWithI18n(<ArtistGrid artists={[]} onSelectArtist={vi.fn()} />);

    expect(screen.getByTestId('artist-grid-empty')).toBeInTheDocument();
    expect(screen.getByText(/no artists yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId('artist-card')).toBeNull();
  });

  it('renders an img element when artwork is provided', () => {
    renderWithI18n(<ArtistGrid artists={ARTISTS} onSelectArtist={vi.fn()} />);

    const img = screen.getByAltText('Artwork for Boards of Canada');
    expect(img).toBeInTheDocument();
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', ARTWORK.objectUrl);
  });

  it('falls back to a placeholder when artwork is absent', () => {
    renderWithI18n(<ArtistGrid artists={ARTISTS} onSelectArtist={vi.fn()} />);

    // Burial has no artwork — the placeholder (a music-note character) is
    // rendered instead of an <img>.
    expect(screen.queryByAltText('Artwork for Burial')).toBeNull();
    const burialCard = screen
      .getAllByTestId('artist-card')
      .find((el) => el.getAttribute('data-artist-id') === 'artist-2');
    expect(burialCard).toBeDefined();
    const placeholder = burialCard!.querySelector(
      '[role="img"][aria-label="Artwork for Burial"]',
    );
    expect(placeholder).not.toBeNull();
  });

  it('activates a card on Enter key', async () => {
    const onSelectArtist = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(<ArtistGrid artists={ARTISTS} onSelectArtist={onSelectArtist} />);

    const secondCard = screen.getAllByTestId('artist-card')[1]!;
    secondCard.focus();
    await user.keyboard('{Enter}');

    expect(onSelectArtist).toHaveBeenCalledWith('artist-2');
  });
});