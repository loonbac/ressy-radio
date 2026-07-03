import type { CSSProperties } from 'react';
import { useT } from '../../i18n/I18nProvider';
import Icon from '../../components/common/Icon';
import { ACCENT_PRESETS, useAccentColor } from '../../utils/useAccentColor';
import styles from './settings.module.css';

/**
 * AccentColorPicker — a grid of preset accent-colour swatches. Clicking one
 * repaints the whole app's primary colour via `useAccentColor` (animated with
 * the circular view transition). The active swatch shows a check.
 */
function AccentColorPicker() {
  const t = useT();
  const { accent, setAccent } = useAccentColor();

  return (
    <div
      className={styles.accentGrid}
      role="group"
      aria-label={t.settings.accentColor}
      data-testid="accent-color-picker"
    >
      {ACCENT_PRESETS.map((preset) => {
        const isActive = accent === preset.value;
        return (
          <button
            key={preset.id}
            type="button"
            className={`${styles.accentSwatch} ${isActive ? styles.accentSwatchActive : ''}`}
            style={{ '--swatch': preset.value } as CSSProperties}
            onClick={() => setAccent(preset.value)}
            aria-label={preset.label}
            aria-pressed={isActive}
            title={preset.label}
            data-testid={`accent-swatch-${preset.id}`}
          >
            {isActive ? <Icon name="check" size={14} aria-hidden /> : null}
          </button>
        );
      })}
    </div>
  );
}

export default AccentColorPicker;
