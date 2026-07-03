import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { formatTime } from '../../../utils/format';
import styles from './player.module.css';

/**
 * SeekBar — CoreBar-style rail that shows the current track position as a
 * cyan-to-dark-cyan fill on a taupe-bordered dark track.
 *
 * Drag/commit semantics:
 * - Click anywhere on the rail to commit a seek at that point.
 * - Press and drag to preview the position locally; the previewed value is
 *   displayed in the left time label while dragging, but `onSeek` is only
 *   fired once on `pointerup` with the final committed value.
 * - The preview never escapes the [0, durationSeconds] range.
 *
 * Duration is clamped to a positive finite value; a zero or missing
 * duration disables the rail (the play button is also disabled in those
 * states, so this is mostly a defensive guard).
 */
export interface SeekBarProps {
  /** Current playback position in seconds. */
  positionSeconds: number;
  /** Total track duration in seconds. */
  durationSeconds: number;
  /** Fires once per commit (click or pointerup). Value is clamped to [0, duration]. */
  onSeek: (seconds: number) => void;
  /** Optional test hook for the rail DOM node. */
  'data-testid'?: string;
}

function clampPercent(value: number): number {
  if (!isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function SeekBar({
  positionSeconds,
  durationSeconds,
  onSeek,
  'data-testid': testId,
}: SeekBarProps) {
  const t = useT();
  const safeDuration = durationSeconds > 0 && isFinite(durationSeconds) ? durationSeconds : 0;
  const safePosition =
    safeDuration > 0 ? Math.max(0, Math.min(positionSeconds, safeDuration)) : 0;

  // Local preview value used only during an active drag. `null` means "no
  // drag in progress — render the upstream position".
  const [dragValue, setDragValue] = useState<number | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);

  // Read dragValue inside the latest closure without forcing a re-bind of
  // every pointer handler on every render.
  const dragValueRef = useRef<number | null>(null);
  dragValueRef.current = dragValue;

  const fillPercent = useMemo(() => {
    const value = dragValue ?? safePosition;
    if (safeDuration <= 0) return 0;
    return clampPercent(value / safeDuration) * 100;
  }, [dragValue, safePosition, safeDuration]);

  const valueAtClientX = useCallback(
    (clientX: number): number => {
      const rail = railRef.current;
      if (rail === null || safeDuration <= 0) return 0;
      const rect = rail.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = clampPercent((clientX - rect.left) / rect.width);
      return ratio * safeDuration;
    },
    [safeDuration],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (safeDuration <= 0) return;
      // Capture so we keep getting move/up events even if the pointer
      // leaves the rail mid-drag. Guarded for environments (jsdom) where
      // the pointer capture API is not implemented on plain divs.
      const target = event.currentTarget;
      if (typeof target.setPointerCapture === 'function') {
        try {
          target.setPointerCapture(event.pointerId);
        } catch {
          /* pointer capture is best-effort */
        }
      }
      const value = valueAtClientX(event.clientX);
      dragValueRef.current = value;
      setDragValue(value);
    },
    [safeDuration, valueAtClientX],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (dragValueRef.current === null) return;
      if (safeDuration <= 0) return;
      const value = valueAtClientX(event.clientX);
      dragValueRef.current = value;
      setDragValue(value);
    },
    [safeDuration, valueAtClientX],
  );

  const commitDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const captured = dragValueRef.current;
      // Release capture even if no drag occurred (a quick click still
      // captures briefly on some browsers).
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
          /* pointer capture is best-effort; ignore failures */
        }
      }
      dragValueRef.current = null;
      setDragValue(null);
      if (captured === null) return;
      if (safeDuration <= 0) return;
      onSeek(captured);
    },
    [onSeek, safeDuration],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (safeDuration <= 0) return;
      const stepLarge = Math.max(5, safeDuration * 0.1);
      const stepSmall = Math.max(1, safeDuration * 0.02);
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onSeek(Math.min(safeDuration, safePosition + (event.shiftKey ? stepLarge : stepSmall)));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onSeek(Math.max(0, safePosition - (event.shiftKey ? stepLarge : stepSmall)));
      } else if (event.key === 'Home') {
        event.preventDefault();
        onSeek(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        onSeek(safeDuration);
      }
    },
    [onSeek, safeDuration, safePosition],
  );

  const displayedSeconds = dragValue ?? safePosition;
  const fillStyle: CSSProperties = { width: `${fillPercent}%` };
  const railClass = [
    styles.seekRail,
    dragValue !== null ? styles.seekRailDragging : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.seekRow} data-testid={testId ?? 'seek-bar'}>
      <span
        className={`${styles.seekTime} ${dragValue !== null ? '' : styles.seekTimeDim}`}
        data-testid="seek-bar-position"
      >
        {formatTime(displayedSeconds)}
      </span>
      <div
        ref={railRef}
        className={railClass}
        role="slider"
        aria-label={t.player.seek}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, safeDuration)}
        aria-valuenow={Math.round(displayedSeconds)}
        aria-valuetext={formatTime(displayedSeconds)}
        aria-disabled={safeDuration <= 0}
        tabIndex={safeDuration > 0 ? 0 : -1}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={commitDrag}
        onPointerCancel={commitDrag}
        onKeyDown={handleKeyDown}
        data-testid="seek-bar-rail"
      >
        <span className={styles.seekFill} style={fillStyle} data-testid="seek-bar-fill" />
      </div>
      <span
        className={`${styles.seekTime} ${styles.seekTimeDim}`}
        data-testid="seek-bar-duration"
      >
        {formatTime(safeDuration)}
      </span>
    </div>
  );
}

export default SeekBar;