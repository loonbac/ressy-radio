import { useEffect, useRef } from 'react';
import type { PlaybackState } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import { mapFrequencyToBars, idleBars } from '../visualizerMath';
import styles from './player.module.css';

/**
 * VisualizerPanel — CAVA-style audio visualizer.
 *
 * Architecture mirrors the LOON Cava.svelte reference: the 26 bar elements are
 * rendered once (no React state per frame); a `requestAnimationFrame` loop
 * reads the analyser's frequency data into a reusable `Uint8Array`, maps it to
 * bar heights via `visualizerMath.mapFrequencyToBars`, and writes the heights
 * directly to each bar's `style.height`. Per-frame React state updates would
 * trigger a full reconciliation per frame at 60fps; the direct-write pattern
 * keeps the animation cost at "one rAF callback + N style writes" with zero
 * React overhead.
 *
 * State transitions:
 *   - `playing` + analyser available + !reducedMotion  → rAF loop animates.
 *   - `paused` / `idle` / `ended` / `buffering` / `loading` / `error` /
 *     `unsupported` → rAF is not scheduled; idle bars render once.
 *   - analyser is `null` (AudioContext not yet initialized) → idle bars.
 *   - `reducedMotion === true` → idle bars, no rAF (CSS handles the global
 *     reduced-motion guard via the prefers-reduced-motion media query, but
 *     the panel also short-circuits in JS so the rAF loop never runs).
 *   - `document.visibilityState === 'hidden'` → rAF skips the analyser read
 *     but keeps itself scheduled so the panel resumes immediately when the
 *     tab becomes visible again.
 *
 * Cleanup: the rAF id is cancelled on unmount and on every dependency change.
 * The reusable `Uint8Array` is replaced (not resized in-place) when the
 * analyser's `frequencyBinCount` changes — e.g. when the AudioEngine swaps
 * the analyser node after a context re-create.
 */

const DEFAULT_BAR_COUNT = 26;
const MAX_BAR_HEIGHT_PX = 60;
// Minimum rendered height (in px). Matches the LOON Cava reference's `2` floor
// so a bar at amplitude 0 still reads as a present, accent-colored element
// instead of collapsing to zero height and disappearing from the layout.
const MIN_BAR_HEIGHT_PX = 2;

export interface VisualizerPanelProps {
  /** Web Audio AnalyserNode; `null` when the engine is not yet initialized. */
  analyser: AnalyserNode | null;
  /** Current playback state. Only `playing` drives the rAF loop. */
  playbackState: PlaybackState;
  /** Whether the user prefers reduced motion. When true, idle bars render. */
  reducedMotion: boolean;
  /** Number of bars to render. Defaults to 26 to match the LOON Cava reference. */
  barCount?: number;
  /** Max bar height in px. Defaults to 60 (full-size). The compact overlay
   *  variant (over the now-playing artwork) passes a small value so the bars
   *  fit inside the artwork instead of overflowing. */
  maxBarHeightPx?: number;
}

function VisualizerPanel({
  analyser,
  playbackState,
  reducedMotion,
  barCount = DEFAULT_BAR_COUNT,
  maxBarHeightPx = MAX_BAR_HEIGHT_PX,
}: VisualizerPanelProps) {
  const t = useT();
  // Refs to each bar element. Populated by the inline ref callback in the JSX
  // below. The array is sparse (some entries may be `undefined` after a
  // partial unmount) and is read-only inside the rAF loop.
  const barsRef = useRef<HTMLDivElement[]>([]);
  // Reusable frequency buffer. Replaced (not resized) when the analyser's
  // frequencyBinCount changes — `Uint8Array` cannot be resized in place.
  // Explicitly typed as `Uint8Array<ArrayBuffer>` (not the default
  // `Uint8Array<ArrayBufferLike>`) because `AnalyserNode.getByteFrequencyData`
  // requires a non-shared backing buffer under TS 5.8's stricter typings.
  const dataRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(0));
  // Holds the latest rAF id so the cleanup can cancel it.
  const rafRef = useRef<number>(0);

  useEffect(() => {
    // Capture the analyser in a local so the closure body always reads from
    // the same reference (avoids the "analyzer swapped between deps and rAF
    // callback" race when the user mashes next/prev rapidly).
    const activeAnalyser = analyser;

    // Decide whether the rAF loop should run. Idle bars render otherwise.
    const shouldAnimate =
      !reducedMotion &&
      playbackState === 'playing' &&
      activeAnalyser !== null &&
      activeAnalyser.frequencyBinCount > 0;

    // Cancel any leftover rAF from a previous render so the previous loop
    // doesn't keep running against a stale analyser.
    if (rafRef.current !== 0) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }

    if (!shouldAnimate) {
      // Render idle bars once so the panel reads as alive-but-quiet. No rAF
      // is scheduled; the panel sits idle until the deps change.
      const idle = idleBars(barCount);
      for (let i = 0; i < barCount; i++) {
        const bar = barsRef.current[i];
        if (bar) {
          bar.style.height = `${Math.max(MIN_BAR_HEIGHT_PX, idle[i]! * maxBarHeightPx)}px`;
        }
      }
      return;
    }

    // Resize the data buffer if the analyser's bin count changed (e.g. a new
    // analyser was wired up). Allocate a fresh array — `Uint8Array` cannot be
    // resized in place without losing its contents.
    if (dataRef.current.length !== activeAnalyser.frequencyBinCount) {
      dataRef.current = new Uint8Array(activeAnalyser.frequencyBinCount);
    }

    const animate = () => {
      // Always re-arm first so a throw inside the body doesn't kill the loop.
      rafRef.current = requestAnimationFrame(animate);

      // Pause while the tab is hidden — the analyser still works but the user
      // can't see the result, and the savings are worth the lost frames. When
      // the tab becomes visible the next rAF callback resumes immediately.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      activeAnalyser.getByteFrequencyData(dataRef.current);
      const heights = mapFrequencyToBars(dataRef.current, barCount);

      // Direct DOM writes — no setState, no React reconciliation.
      for (let i = 0; i < barCount; i++) {
        const bar = barsRef.current[i];
        if (bar) {
          bar.style.height = `${Math.max(MIN_BAR_HEIGHT_PX, heights[i]! * maxBarHeightPx)}px`;
        }
      }
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current !== 0) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [analyser, playbackState, reducedMotion, barCount, maxBarHeightPx]);

  // The JSX uses an inline ref callback because the ref array needs the index
  // to know which slot to write into. Inline closures are fine here because
  // React only invokes them on mount/unmount, not on every render.
  return (
    <div
      className={styles.visualizer}
      role="img"
      aria-label={t.visualizer.aria}
      data-testid="visualizer-panel"
    >
      {Array.from({ length: barCount }, (_, i) => (
        <div
          key={i}
          ref={(el) => {
            // Inline assignment to barsRef so the ref callback doesn't need
            // to allocate a new function per render (which would warn under
            // React 19's stricter ref stability checks).
            if (el) {
              barsRef.current[i] = el;
            } else {
              // On unmount, clear the slot so a future mount can fill it.
              barsRef.current[i] = undefined as unknown as HTMLDivElement;
            }
          }}
          className={styles.visualizerBar}
          data-testid="visualizer-bar"
          data-bar-index={i}
          style={{ height: `${MIN_BAR_HEIGHT_PX}px` }}
        />
      ))}
    </div>
  );
}

export default VisualizerPanel;