import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArtworkRef } from '../../../../types/music';
import AlbumGrid from '../AlbumGrid';

const ARTWORK: ArtworkRef = {
  objectUrl: 'blob:test-album-artwork',
  width: 320,
  height: 320,
  source: 'embedded',
};

const ALBUMS = [
  {
    id: 'album-1',
    title: 'Music Has the Right to Children',
    artist: 'Boards of Canada',
    trackCount: 18,
    artwork: ARTWORK,
    year: 1998,
  },
  {
    id: 'album-2',
    title: 'Untrue',
    artist: 'Burial',
    trackCount: 12,
  },
];

describe('AlbumGrid', () => {
  it('renders one card per album', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    const cards = screen.getAllByTestId('album-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByText('Music Has the Right to Children')).toBeInTheDocument();
    expect(screen.getByText('Untrue')).toBeInTheDocument();
  });

  it('shows the artist and year on each card', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    expect(screen.getByText('Boards of Canada')).toBeInTheDocument();
    expect(screen.getByText('Burial')).toBeInTheDocument();
    expect(screen.getByText('1998')).toBeInTheDocument();
  });

  it('hides the year when it is not provided', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    // Burial's album entry has no `year`, so only "1998" should appear in the
    // document (Boards of Canada's album).
    expect(screen.getAllByText('1998')).toHaveLength(1);
  });

  it('shows a track-count badge for each album', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    expect(screen.getByText('18 tracks')).toBeInTheDocument();
    expect(screen.getByText('12 tracks')).toBeInTheDocument();
  });

  it('uses the singular "track" label when count is 1', () => {
    renderWithI18n(
      <AlbumGrid
        albums={[
          { id: 'a', title: 'Single', artist: 'X', trackCount: 1 },
        ]}
        onSelectAlbum={vi.fn()}
      />,
    );

    expect(screen.getByText('1 track')).toBeInTheDocument();
  });

  it('calls onSelectAlbum with the clicked album id', async () => {
    const onSelectAlbum = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={onSelectAlbum} />);

    const cards = screen.getAllByTestId('album-card');
    await user.click(cards[1]!);

    expect(onSelectAlbum).toHaveBeenCalledTimes(1);
    expect(onSelectAlbum).toHaveBeenCalledWith('album-2');
  });

  it('shows the EmptyState when no albums are provided', () => {
    renderWithI18n(<AlbumGrid albums={[]} onSelectAlbum={vi.fn()} />);

    expect(screen.getByTestId('album-grid-empty')).toBeInTheDocument();
    expect(screen.getByText(/no albums yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId('album-card')).toBeNull();
  });

  it('renders an img element when artwork is provided', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    const img = screen.getByAltText('Artwork for Music Has the Right to Children');
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', ARTWORK.objectUrl);
  });

  it('falls back to a placeholder when artwork is absent', () => {
    renderWithI18n(<AlbumGrid albums={ALBUMS} onSelectAlbum={vi.fn()} />);

    expect(screen.queryByAltText('Artwork for Untrue')).toBeNull();
  });
});