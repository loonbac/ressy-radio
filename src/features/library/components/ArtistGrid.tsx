import type { KeyboardEvent } from 'react';
import type { ArtworkRef } from '../../../types/music';
import { useT } from '../../../i18n/I18nProvider';
import ArtworkImage from '../../../components/common/ArtworkImage';
import EmptyState from '../../../components/common/EmptyState';
import styles from './library.module.css';

/**
 * ArtistGrid — responsive grid of artist cards.
 *
 * Each artist is rendered as a clickable card showing the artist's artwork (or
 * a fallback music-note placeholder when none is available), the artist name in
 * the LOON cyan/uppercase style, and the album + track counts as a small beige
 * subtitle. Cards are buttons so keyboard users can activate them with Enter
 * or Space (matching the standard HTML button semantics).
 *
 * The component is fully controlled — all data + the click handler come in
 * through props. The parent (LibraryWorkspace in PR-4c) decides what selecting
 * an artist means (today: navigate to an artist detail view; tomorrow: filter
 * the library tracks by that artist).
 *
 * When the list is empty, an `EmptyState` is rendered instead of an empty grid
 * so the user understands the surface is intentional rather than broken.
 */
export interface ArtistGridArtist {
  id: string;
  name: string;
  albumCount: number;
  trackCount: number;
  artwork?: ArtworkRef;
}

export interface ArtistGridProps {
  artists: ArtistGridArtist[];
  onSelectArtist: (artistId: string) => void;
  /** Message shown when the list is empty. Defaults to the translated copy. */
  emptyTitle?: string;
  emptyHint?: string;
}

function ArtistGrid({
  artists,
  onSelectArtist,
  emptyTitle,
  emptyHint,
}: ArtistGridProps) {
  const t = useT();
  const resolvedTitle = emptyTitle ?? t.empty.noArtists;
  const resolvedHint = emptyHint ?? t.empty.artistsHint;

  if (artists.length === 0) {
    return (
      <div data-testid="artist-grid-empty">
        <EmptyState title={resolvedTitle} hint={resolvedHint} />
      </div>
    );
  }

  return (
    <div className={`${styles.artistGrid} anim-rise-in`} role="list" data-testid="artist-grid">
      {artists.map((artist) => (
        <ArtistCard
          key={artist.id}
          artist={artist}
          onActivate={() => onSelectArtist(artist.id)}
        />
      ))}
    </div>
  );
}

interface ArtistCardProps {
  artist: ArtistGridArtist;
  onActivate: () => void;
}

function ArtistCard({ artist, onActivate }: ArtistCardProps) {
  const t = useT();

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    // Buttons natively handle Enter and Space; only intercept other activations
    // (e.g. NumpadEnter on Firefox) by re-using the same path.
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  }

  const counts = t.grid.artistCounts(artist.albumCount, artist.trackCount);

  return (
    <button
      type="button"
      className={styles.artistCard}
      onClick={onActivate}
      onKeyDown={handleKeyDown}
      aria-label={t.track.selectArtistAria(artist.name)}
      data-testid="artist-card"
      data-artist-id={artist.id}
      role="listitem"
    >
      <ArtworkImage
        {...(artist.artwork !== undefined ? { artwork: artist.artwork } : {})}
        alt={t.track.artworkAria.artist(artist.name)}
        size="medium"
      />
      <span className={styles.artistCardName}>{artist.name}</span>
      <span className={styles.artistCardCounts}>{counts}</span>
    </button>
  );
}

export default ArtistGrid;
