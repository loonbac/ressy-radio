import { useCallback } from 'react';
import type { KeyboardEvent } from 'react';
import { usePlayerStore } from '../../../stores/playerStore';
import { useT } from '../../../i18n/I18nProvider';
import { playerController } from '../../player/playerController';
import styles from '../dj.module.css';

/**
 * NormalizeToggle — loudness-normalizer switch, shown in the sidebar audio
 * section next to the crossfade / Auto-DJ controls.
 *
 * It used to live as an icon-only button in the now-playing bar, where it
 * read as a mystery glyph. Here it carries an explicit text label
 * ("Normalizar volumen") so the user knows exactly what it does, and the
 * status dot (green on / grey off) shows state at a glance — matching the
 * `DjToggle` pattern.
 *
 * Fully store-driven: reads `normalizeLoudness` from `playerStore` and writes
 * through `playerController.setNormalizeLoudness` (which keeps the store and
 * the AudioEngine compressor branch in sync).
 */
function NormalizeToggle() {
  const t = useT();
  const normalizeLoudness = usePlayerStore((s) => s.normalizeLoudness);

  const toggle = useCallback((): void => {
    playerController.setNormalizeLoudness(!normalizeLoudness);
  }, [normalizeLoudness]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>): void => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        playerController.setNormalizeLoudness(!normalizeLoudness);
      }
    },
    [normalizeLoudness],
  );

  const className = [styles.djToggle, normalizeLoudness ? styles.djToggleOn : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={className}
      onClick={toggle}
      onKeyDown={handleKeyDown}
      aria-pressed={normalizeLoudness}
      aria-label={normalizeLoudness ? t.player.normalizeToggleOn : t.player.normalizeToggle}
      data-testid="normalize-toggle"
      data-enabled={normalizeLoudness ? 'true' : 'false'}
    >
      <span className={styles.djToggleDot} aria-hidden="true" />
      <span className={styles.djToggleLabel}>{t.player.normalizeToggle}</span>
    </button>
  );
}

export default NormalizeToggle;
