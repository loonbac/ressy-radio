import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import styles from './player.module.css';

/**
 * CrossfadeControl — CoreBar-style rail that maps a 0 → 12 s range to the
 * percentage of the rail. Drag commits the new value via `onCrossfadeChange`
 * on `pointerup` (clicks commit immediately).
 *
 * The label flips between "Crossfade: Off" (when 0) and "Crossfade: Ns"
 * (otherwise) so the user always sees the currently-configured value.
 */
export interface CrossfadeControlProps {
  /** Current crossfade duration in seconds. Clamped to [0, MAX]. */
  crossfadeSeconds: number;
  /** Fires with the new duration (seconds) on commit. */
  onCrossfadeChange: (seconds: number) => void;
  /** Optional disabled state. */
  disabled?: boolean;
}

const CROSSFADE_MIN = 0;
const CROSSFADE_MAX = 12;

function clampCrossfade(value: number): number {
  if (!isFinite(value)) return CROSSFADE_MIN;
  if (value < CROSSFADE_MIN) return CROSSFADE_MIN;
  if (value > CROSSFADE_MAX) return CROSSFADE_MAX;
  return value;
}

function secondsAtClientX(
  clientX: number,
  rail: HTMLDivElement | null,
): number {
  if (rail === null) return CROSSFADE_MIN;
  const rect = rail.getBoundingClientRect();
  if (rect.width <= 0) return CROSSFADE_MIN;
  const ratio = (clientX - rect.left) / rect.width;
  if (ratio < 0) return CROSSFADE_MIN;
  if (ratio > 1) return CROSSFADE_MAX;
  // Snap to whole seconds — the design labels use integer second values
  // ("Crossfade: 3s") and the AudioEngine's equal-power scheduler treats
  // sub-second values identically.
  return Math.round(ratio * CROSSFADE_MAX);
}

function CrossfadeControl({
  crossfadeSeconds,
  onCrossfadeChange,
  disabled = false,
}: CrossfadeControlProps) {
  const t = useT();
  const safeSeconds = clampCrossfade(crossfadeSeconds);
  const railRef = useRef<HTMLDivElement | null>(null);
  const [dragValue, setDragValue] = useState<number | null>(null);

  const displayed = dragValue ?? safeSeconds;
  const fillPercent = (displayed / CROSSFADE_MAX) * 100;
  const fillStyle: CSSProperties = { width: `${fillPercent}%` };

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
      const value = secondsAtClientX(event.clientX, railRef.current);
      setDragValue(value);
      onCrossfadeChange(value);
    },
    [disabled, onCrossfadeChange],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      if (dragValue === null) return;
      const value = secondsAtClientX(event.clientX, railRef.current);
      setDragValue(value);
    },
    [disabled, dragValue],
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
      onCrossfadeChange(finalValue);
    },
    [disabled, dragValue, onCrossfadeChange],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        onCrossfadeChange(clampCrossfade(safeSeconds + 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        onCrossfadeChange(clampCrossfade(safeSeconds - 1));
      } else if (event.key === 'Home') {
        event.preventDefault();
        onCrossfadeChange(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        onCrossfadeChange(CROSSFADE_MAX);
      }
    },
    [disabled, onCrossfadeChange, safeSeconds],
  );

  // "Crossfade: Off" / "Crossfade: Ns" labels — built from the active
  // translations so each locale controls how the value is rendered.
  const label =
    displayed === 0
      ? `${t.player.crossfade}: ${t.player.crossfadeOff}`
      : `${t.player.crossfade}: ${displayed}s`;
  const labelClass =
    displayed === 0 ? styles.crossfadeLabel : `${styles.crossfadeLabel} ${styles.crossfadeLabelActive}`;

  return (
    <div className={styles.crossfadeGroup} data-testid="crossfade-control">
      <span className={labelClass} data-testid="crossfade-label">
        {label}
      </span>
      <div
        ref={railRef}
        className={styles.crossfadeRail}
        role="slider"
        aria-label={t.player.crossfade}
        aria-valuemin={CROSSFADE_MIN}
        aria-valuemax={CROSSFADE_MAX}
        aria-valuenow={displayed}
        aria-valuetext={label}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={commitDrag}
        onPointerCancel={commitDrag}
        onKeyDown={handleKeyDown}
        data-testid="crossfade-rail"
      >
        <span className={styles.crossfadeFill} style={fillStyle} data-testid="crossfade-fill" />
      </div>
    </div>
  );
}

export default CrossfadeControl;
