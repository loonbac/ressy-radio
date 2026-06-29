import { useCallback } from 'react';
import type { KeyboardEvent } from 'react';
import { useDjStore } from '../../../stores/djStore';
import { useT } from '../../../i18n/I18nProvider';
import styles from '../dj.module.css';

/**
 * DjToggle — LOON CRT-style toggle for the Auto-DJ engine.
 *
 * Visual states:
 * - **off** — taupe border, beige text, red status dot.
 * - **on** — cyan border + cyan text + cyan CRT glow, green status dot.
 *
 * The component reads `isAutoDjEnabled` from `djStore` and writes back via
 * `setAutoDj`. It is fully store-driven; no local state.
 *
 * The dot is a 0.5rem circle that flips between `--color-red` (off) and
 * `--color-crt` (on) so the user can read the state at a glance from across
 * the room, in line with the LOON "ambient indicator" pattern used by the
 * transport controls.
 */
export interface DjToggleProps {
  /** When `true`, the toggle is disabled and cannot be clicked. */
  disabled?: boolean;
}

function DjToggle({ disabled = false }: DjToggleProps) {
  const t = useT();
  const isAutoDjEnabled = useDjStore((s) => s.isAutoDjEnabled);
  const setAutoDj = useDjStore((s) => s.setAutoDj);

  const handleClick = useCallback((): void => {
    if (disabled) return;
    setAutoDj(!isAutoDjEnabled);
  }, [disabled, isAutoDjEnabled, setAutoDj]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>): void => {
      if (disabled) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setAutoDj(!isAutoDjEnabled);
      }
    },
    [disabled, isAutoDjEnabled, setAutoDj],
  );

  const className = [
    styles.djToggle,
    isAutoDjEnabled ? styles.djToggleOn : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  const stateLabel = isAutoDjEnabled ? t.dj.toggle.on : t.dj.toggle.off;

  return (
    <button
      type="button"
      className={className}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      aria-pressed={isAutoDjEnabled}
      aria-label={stateLabel}
      data-testid="dj-toggle"
      data-enabled={isAutoDjEnabled ? 'true' : 'false'}
    >
      <span className={styles.djToggleDot} aria-hidden="true" />
      <span className={styles.djToggleLabel}>{t.dj.toggle.label}</span>
      <span className={styles.djToggleState} data-testid="dj-toggle-state">
        {stateLabel}
      </span>
    </button>
  );
}

export default DjToggle;