import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  useDjStore,
  CROSSFADE_MIN_SEC,
  CROSSFADE_MAX_SEC,
} from '../../../stores/djStore';
import { useT } from '../../../i18n/I18nProvider';
import styles from '../dj.module.css';

/**
 * CrossfadePreview — LOON-styled 5–20s slider wired to `djStore.crossfadeDurationSec`.
 *
 * Range: inclusive [CROSSFADE_MIN_SEC, CROSSFADE_MAX_SEC]. The store action
 * `setCrossfadeDuration` clamps out-of-range values so callers can pass raw
 * pixel-derived numbers without worrying about boundaries.
 *
 * Drag commits the new value on `pointerup` (clicks commit immediately via
 * `pointerdown`). The slider is keyboard-accessible: ArrowLeft/Right moves
 * by 1s, Home/End jump to min/max.
 */
export interface CrossfadePreviewProps {
  /** When `true`, the slider is disabled. */
  disabled?: boolean;
}

/**
 * Convert a `clientX` pixel position into the seconds value inside the rail.
 * Snap to whole seconds — the design labels use integer values ("10s") and
 * the Auto-DJ engine treats sub-second values identically.
 */
function secondsAtClientX(clientX: number, rail: HTMLDivElement | null): number {
  if (rail === null) return CROSSFADE_MIN_SEC;
  const rect = rail.getBoundingClientRect();
  if (rect.width <= 0) return CROSSFADE_MIN_SEC;
  const ratio = (clientX - rect.left) / rect.width;
  if (ratio < 0) return CROSSFADE_MIN_SEC;
  if (ratio > 1) return CROSSFADE_MAX_SEC;
  return Math.round(CROSSFADE_MIN_SEC + ratio * (CROSSFADE_MAX_SEC - CROSSFADE_MIN_SEC));
}

/**
 * Clamp a value into the [MIN, MAX] range, falling back to MIN for non-finite
 * inputs. Used for defensive rendering when the underlying store has drifted
 * out of bounds (e.g. legacy state, hand-edited localStorage, race conditions
 * between writes). The store action `setCrossfadeDuration` clamps too, but
 * the UI should never display a value the slider cannot represent.
 */
function clampForDisplay(value: number): number {
  if (!Number.isFinite(value)) return CROSSFADE_MIN_SEC;
  if (value < CROSSFADE_MIN_SEC) return CROSSFADE_MIN_SEC;
  if (value > CROSSFADE_MAX_SEC) return CROSSFADE_MAX_SEC;
  return value;
}

function CrossfadePreview({ disabled = false }: CrossfadePreviewProps) {
  const t = useT();
  const crossfadeDurationSec = useDjStore((s) => s.crossfadeDurationSec);
  const setCrossfadeDuration = useDjStore((s) => s.setCrossfadeDuration);

  const railRef = useRef<HTMLDivElement | null>(null);
  const [dragValue, setDragValue] = useState<number | null>(null);

  // Defensive clamp on display: the store is the source of truth, but if it
  // somehow ends up out of range (stale state, NaN, etc.) the UI should never
  // show a value the slider cannot represent.
  const rawDisplayed = dragValue ?? crossfadeDurationSec;
  const displayed = clampForDisplay(rawDisplayed);
  const range = CROSSFADE_MAX_SEC - CROSSFADE_MIN_SEC;
  const fillPercent = ((displayed - CROSSFADE_MIN_SEC) / range) * 100;
  const fillStyle: CSSProperties = { width: `${fillPercent}%` };

  const commit = useCallback(
    (value: number): void => {
      if (disabled) return;
      setCrossfadeDuration(value);
    },
    [disabled, setCrossfadeDuration],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (disabled) return;
      const target = event.currentTarget;
      if (typeof target.setPointerCapture === 'function') {
        try {
          target.setPointerCapture(event.pointerId);
        } catch {
          /* best-effort */
        }
      }
      const value = secondsAtClientX(event.clientX, railRef.current);
      setDragValue(value);
      commit(value);
    },
    [disabled, commit],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (disabled) return;
      if (dragValue === null) return;
      setDragValue(secondsAtClientX(event.clientX, railRef.current));
    },
    [disabled, dragValue],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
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
          /* best-effort */
        }
      }
      const finalValue = dragValue;
      setDragValue(null);
      if (finalValue !== null) commit(finalValue);
    },
    [commit, dragValue],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>): void => {
      if (disabled) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        commit(Math.min(CROSSFADE_MAX_SEC, crossfadeDurationSec + 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        commit(Math.max(CROSSFADE_MIN_SEC, crossfadeDurationSec - 1));
      } else if (event.key === 'Home') {
        event.preventDefault();
        commit(CROSSFADE_MIN_SEC);
      } else if (event.key === 'End') {
        event.preventDefault();
        commit(CROSSFADE_MAX_SEC);
      }
    },
    [commit, crossfadeDurationSec, disabled],
  );

  return (
    <div className={styles.crossfade} data-testid="dj-crossfade">
      <div className={styles.crossfadeHeader}>
        <span>{t.dj.crossfade.label}</span>
        <span className={styles.crossfadeValue} data-testid="dj-crossfade-value">
          {t.dj.crossfade.value(displayed)}
        </span>
      </div>
      <div
        ref={railRef}
        className={styles.crossfadeRail}
        role="slider"
        aria-label={t.dj.crossfade.label}
        aria-valuemin={CROSSFADE_MIN_SEC}
        aria-valuemax={CROSSFADE_MAX_SEC}
        aria-valuenow={displayed}
        aria-valuetext={t.dj.crossfade.value(displayed)}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        data-testid="dj-crossfade-rail"
      >
        <span className={styles.crossfadeFill} style={fillStyle} data-testid="dj-crossfade-fill" />
      </div>
    </div>
  );
}

export default CrossfadePreview;