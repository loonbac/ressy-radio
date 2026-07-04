import type { KeyboardEvent } from 'react';
import type { ArtworkRef } from '../../../types/music';
import { useT } from '../../../i18n/I18nProvider';
import ArtworkImage from '../../../components/common/ArtworkImage';
import EmptyState from '../../../components/common/EmptyState';
import styles from './library.module.css';

/**
 * AlbumGrid — responsive grid of album cards.
 *
 * Each album is rendered as a clickable card showing the album artwork, the
 * album title (cyan uppercase), the artist + year subtitle, and a small track-
 * count badge in the LOON dark-cyan pill style. Cards are buttons so keyboard
 * users can activate them with Enter or Space.
 *
 * The component is fully controlled — all data + the click handler come in
 * through props. The parent decides what selecting an album means (today:
 * filter the library tracks by that album).
 *
 * When the list is empty, an `EmptyState` is rendered instead of an empty grid.
 */
export interface AlbumGridAlbum {
  id: string;
  title: string;
  artist: string;
  trackCount: number;
  artwork?: ArtworkRef;
  year?: number;
}

export interface AlbumGridProps {
  albums: AlbumGridAlbum[];
  onSelectAlbum: (albumId: string) => void;
  emptyTitle?: string;
  emptyHint?: string;
}

function AlbumGrid({
  albums,
  onSelectAlbum,
  emptyTitle,
  emptyHint,
}: AlbumGridProps) {
  const t = useT();
  const resolvedTitle = emptyTitle ?? t.empty.noAlbums;
  const resolvedHint = emptyHint ?? t.empty.albumsHint;

  if (albums.length === 0) {
    return (
      <div data-testid="album-grid-empty">
        <EmptyState title={resolvedTitle} hint={resolvedHint} />
      </div>
    );
  }

  return (
    <div className={`${styles.albumGrid} anim-rise-in`} role="list" data-testid="album-grid">
      {albums.map((album) => (
        <AlbumCard
          key={album.id}
          album={album}
          onActivate={() => onSelectAlbum(album.id)}
        />
      ))}
    </div>
  );
}

interface AlbumCardProps {
  album: AlbumGridAlbum;
  onActivate: () => void;
}

function AlbumCard({ album, onActivate }: AlbumCardProps) {
  const t = useT();

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  }

  const yearSuffix = album.year !== undefined ? ` (${album.year})` : '';
  const trackCountLabel = t.grid.albumTrackCount(album.trackCount);

  return (
    <button
      type="button"
      className={styles.albumCard}
      onClick={onActivate}
      onKeyDown={handleKeyDown}
      aria-label={t.track.selectAlbumAria(album.title, album.artist)}
      data-testid="album-card"
      data-album-id={album.id}
      role="listitem"
    >
      <ArtworkImage
        {...(album.artwork !== undefined ? { artwork: album.artwork } : {})}
        alt={t.track.artworkAria.album(album.title)}
        size="medium"
        className={styles.albumCardArt ?? ''}
      />
      <span className={styles.albumCardTitle}>{album.title}</span>
      <div className={styles.albumCardMeta}>
        <span className={styles.albumCardArtist}>{album.artist}</span>
        {album.year !== undefined ? (
          <span className={styles.albumCardYear}>{album.year}</span>
        ) : null}
      </div>
      <span
        className={styles.albumCardTrackCount}
        aria-label={trackCountLabel}
      >
        {trackCountLabel}
      </span>
    </button>
  );
}

export default AlbumGrid;
