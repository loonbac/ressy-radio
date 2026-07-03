import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import Icon from '../../../components/common/Icon';
import type { IconName } from '../../../components/common/Icon';
import styles from './player.module.css';

/**
 * VolumeControl — horizontal CoreBar-style rail (0 → 1) with a mute toggle
 * button on the left and a small percentage indicator on the right.
 *
 * The mute button renders an inline-SVG speaker glyph from the unified
 * `<Icon />` component. The icon swaps between four states based on volume
 * / mute so the user always sees a meaningful affordance:
 * - muted            → `<Icon name="volume-mute" />`  (speaker + X)
 * - volume < 0.34    → `<Icon name="volume-low" />`    (speaker + 1 wave)
 * - volume < 0.67    → `<Icon name="volume-medium" />` (speaker + 2 waves)
 * - otherwise        → `<Icon name="volume-high" />`   (speaker + 3 waves)
 *
 * Drag/commit semantics mirror `SeekBar`: click commits, drag previews,
 * pointerup commits via `onVolumeChange`.
 */
export interface VolumeControlProps {
  /** Volume in the range [0, 1]. Values outside this range are clamped. */
  volume: number;
  /** Whether the player output is muted. */
  muted: boolean;
  /** Fires with the new volume (in [0, 1]) on click or pointerup. */
  onVolumeChange: (volume: number) => void;
  /** Toggles the muted flag. */
  onMuteToggle: () => void;
  /** Disabled state — typically mirrors FLAC / audio support. */
  disabled?: boolean;
}

const VOLUME_MIN = 0;
const VOLUME_MAX = 1;

function clampVolume(value: number): number {
  if (!isFinite(value)) return 0;
  if (value < VOLUME_MIN) return VOLUME_MIN;
  if (value > VOLUME_MAX) return VOLUME_MAX;
  return value;
}

function speakerIcon(volume: number, muted: boolean): IconName {
  if (muted || volume <= 0) return 'volume-mute';
  if (volume < 0.34) return 'volume-low';
  if (volume < 0.67) return 'volume-medium';
  return 'volume-high';
}

function VolumeControl({
  volume,
  muted,
  onVolumeChange,
  onMuteToggle,
  disabled = false,
}: VolumeControlProps) {
  const t = useT();
  const safeVolume = clampVolume(volume);
  const railRef = useRef<HTMLDivElement | null>(null);
  const [dragValue, setDragValue] = useState<number | null>(null);

  const effectiveVolume = muted ? 0 : dragValue ?? safeVolume;

  const fillPercent = useMemo(() => clampVolume(effectiveVolume) * 100, [effectiveVolume]);

  const fillStyle: CSSProperties = { width: `${fillPercent}%` };

  const valueAtClientX = useCallback((clientX: number): number => {
    const rail = railRef.current;
    if (rail === null) return 0;
    const rect = rail.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = (clientX - rect.left) / rect.width;
    return clampVolume(ratio);
  }, []);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      const target = event.currentTarget;
      if (typeof target.setPointerCapture === 'function') {
        try {
          target.setPointerCapture(event.pointerId);
        } catch {
          /* pointer capture is best-effort */
        }
      }
      const value = valueAtClientX(event.clientX);
      setDragValue(value);
      // Commit immediately on click — this matches Spotify/iTunes-style
      // volume sliders and matches the design's "Click to set volume".
      onVolumeChange(value);
    },
    [disabled, onVolumeChange, valueAtClientX],
  );

  /**
   * Scroll-wheel support — hovering the rail and scrolling up/down adjusts
   * the volume in 2% steps (matching the keyboard ArrowUp/Down behavior).
   * This is the muscle-memory shortcut that desktop audio apps have used
   * for 20 years; without it the rail feels broken because the visible
   * target is so small that finding the exact drag handle is annoying.
   */
  const handleWheel = useCallback(
    (event: WheelEvent) => {
      if (disabled) return;
      // Only respond to vertical scroll (deltaY). Horizontal scroll is a
      // gesture we don't want to steal.
      if (event.deltaY === 0) return;
      event.preventDefault();
      const step = event.shiftKey ? 0.1 : 0.02;
      // deltaY > 0 means scrolling DOWN. Convention: scroll down lowers
      // volume, scroll up raises it. Some apps invert this; we follow the
      // OS-level audio slider convention.
      const direction = event.deltaY > 0 ? -1 : 1;
      onVolumeChange(clampVolume(safeVolume + direction * step));
    },
    [disabled, onVolumeChange, safeVolume],
  );

  // Attach the wheel handler natively with `passive: false` so `preventDefault`
  // can suppress page scroll while adjusting volume. React's synthetic onWheel
  // is passive, so it cannot preventDefault — hence the manual listener.
  useEffect(() => {
    const rail = railRef.current;
    if (rail === null) return;
    rail.addEventListener('wheel', handleWheel, { passive: false });
    return () => rail.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      if (dragValue === null) return;
      const value = valueAtClientX(event.clientX);
      setDragValue(value);
      // Apply the volume LIVE while dragging (not just on release) so the user
      // hears the change as they move the slider.
      onVolumeChange(value);
    },
    [disabled, dragValue, valueAtClientX, onVolumeChange],
  );

  const commitDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const target = event.currentTarget;
      if (
        typeof target.hasPointerCapture === 'function' &&
        typeof target.releasePointerCapture === 'function'
      ) {
        try {
          if (target.hasPointerCapture(event.pointerId)) {
            target.releasePointerCapture(event.pointerId);
          }
        } catch {
          /* pointer capture is best-effort */
        }
      }
      const finalValue = dragValue;
      setDragValue(null);
      if (finalValue === null) return;
      if (disabled) return;
      onVolumeChange(finalValue);
    },
    [disabled, dragValue, onVolumeChange],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      const stepSmall = 0.02;
      const stepLarge = 0.1;
      const step = event.shiftKey ? stepLarge : stepSmall;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        onVolumeChange(clampVolume(safeVolume + step));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        onVolumeChange(clampVolume(safeVolume - step));
      } else if (event.key === 'Home') {
        event.preventDefault();
        onVolumeChange(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        onVolumeChange(1);
      }
    },
    [disabled, onVolumeChange, safeVolume],
  );

  const percentLabel = `${Math.round(effectiveVolume * 100)}%`;
  const iconName = speakerIcon(safeVolume, muted);

  // The "Volume" aria-label is a static label on the rail; the rail's
  // aria-valuetext stays the live percentage so screen readers get the
  // updated value when the user drags.
  return (
    <div className={styles.volumeGroup} data-testid="volume-control">
      <button
        type="button"
        className={`${styles.volumeIconButton} ${muted ? styles.volumeIconMuted : ''}`}
        onClick={onMuteToggle}
        disabled={disabled}
        aria-label={muted ? t.player.unmute : t.player.mute}
        aria-pressed={muted}
        title={muted ? t.player.unmute : t.player.mute}
        data-testid="volume-mute-button"
      >
        <Icon name={iconName} size={16} aria-hidden />
      </button>

      {/* Always-visible inline slider (Spotify-desktop style). */}
      <div
        ref={railRef}
        className={styles.volumeRail}
        role="slider"
        aria-label={t.player.mute}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(effectiveVolume * 100)}
        aria-valuetext={percentLabel}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={commitDrag}
        onPointerCancel={commitDrag}
        onKeyDown={handleKeyDown}
        data-testid="volume-rail"
      >
        <span className={styles.volumeFill} style={fillStyle} data-testid="volume-fill" />
      </div>
      <span className={styles.volumeValue} aria-hidden="true" data-testid="volume-value">
        {percentLabel}
      </span>
    </div>
  );
}

export default VolumeControl;
