import type { ArtworkRef } from '../../types/music';
import Icon from './Icon';
import styles from './common.module.css';

export interface ArtworkImageProps {
  artwork?: ArtworkRef;
  alt: string;
  size: 'thumb' | 'medium' | 'large';
  className?: string;
}

const sizeClass: Record<ArtworkImageProps['size'], string> = {
  thumb: styles.artworkThumb ?? '',
  medium: styles.artworkMedium ?? '',
  large: styles.artworkLarge ?? '',
};

/**
 * Pixel size for the placeholder `<Icon name="music-note" />`. Picked so the
 * glyph occupies ~50% of the frame edge — large enough to read as an
 * affordance, small enough not to compete with real artwork.
 */
const PLACEHOLDER_ICON_SIZE: Record<ArtworkImageProps['size'], number> = {
  thumb: 24,
  medium: 48,
  large: 96,
};

function ArtworkImage({ artwork, alt, size, className }: ArtworkImageProps) {
  const frame = [styles.artwork, sizeClass[size], className]
    .filter(Boolean)
    .join(' ');

  if (artwork) {
    return (
      <div className={frame}>
        <img
          className={styles.artworkImg}
          src={artwork.objectUrl}
          alt={alt}
          width={artwork.width}
          height={artwork.height}
          loading="lazy"
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div className={frame} role="img" aria-label={alt}>
      <div className={styles.artworkPlaceholder} aria-hidden="true">
        <Icon name="music-note" size={PLACEHOLDER_ICON_SIZE[size]} />
      </div>
    </div>
  );
}

export default ArtworkImage;