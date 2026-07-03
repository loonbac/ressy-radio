import { queueSavePrefs } from '../services/userPrefs';
import { useEffect } from 'react';

/**
 * useInterfaceZoom
 * ----------------
 * Browser-style UI zoom for the whole app, driven by the usual shortcuts:
 *
 *   - `Ctrl`/`Cmd` + mouse wheel     → zoom in / out
 *   - `Ctrl`/`Cmd` + `+` / `=`       → zoom in
 *   - `Ctrl`/`Cmd` + `-`             → zoom out
 *   - `Ctrl`/`Cmd` + `0`             → reset to 100 %
 *
 * The zoom factor is applied with the CSS `zoom` property on the document root,
 * which reflows the layout (unlike `transform: scale`, which would leave the
 * original box size and break scrolling). `zoom` is supported by the Tauri
 * WebKitGTK WebView and by Chromium/Firefox for the browser dev target.
 *
 * The chosen level is persisted to `localStorage` so it survives reloads, and
 * re-applied on mount. Mount once near the composition root.
 */
const STORAGE_KEY = 'ui.zoom';
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const KEY_STEP = 0.1; // per +/- keypress
const WHEEL_STEP = 0.0015; // per wheel delta unit (trackpads send small deltas)

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function useInterfaceZoom(): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const root = document.documentElement;

    const readStored = (): number => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return raw ? clampZoom(parseFloat(raw)) : 1;
      } catch {
        return 1;
      }
    };

    let zoom = readStored();

    const apply = (next: number, persistChange = true): void => {
      zoom = clampZoom(Math.round(next * 100) / 100);
      // The `zoom` CSS property is not in the standard typings; assign via the
      // string-indexed style so TypeScript doesn't reject it.
      (root.style as CSSStyleDeclaration & Record<string, string>).zoom = String(zoom);

      // Expose a per-engine compensation factor so the fixed `100vw/100vh` shell
      // stays exactly one viewport at any zoom. Engines disagree on whether CSS
      // `zoom` scales viewport units: Chromium does NOT (a 100vh box renders at
      // viewport × zoom → overflows), WebKitGTK DOES (100vh already equals the
      // window). Measuring a 100vh probe against innerHeight yields the right
      // divisor automatically: ≈zoom on Chromium, ≈1 on WebKit. The shell uses
      // calc(100vh / var(--app-zoom)).
      let factor = 1;
      if (typeof document !== 'undefined' && document.body) {
        const probe = document.createElement('div');
        probe.style.cssText =
          'position:fixed;top:0;left:0;width:0;height:100vh;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
        const probeH = probe.getBoundingClientRect().height;
        probe.remove();
        const innerH = window.innerHeight;
        if (innerH > 0 && probeH > 0) {
          const ratio = probeH / innerH;
          if (Number.isFinite(ratio) && ratio > 0.1) factor = ratio;
        }
      }
      root.style.setProperty('--app-zoom', String(Math.round(factor * 1000) / 1000));

      if (persistChange) {
        try {
          window.localStorage.setItem(STORAGE_KEY, String(zoom));
        } catch {
          /* storage unavailable — zoom still applies for this session */
        }
        queueSavePrefs();
      }
    };

    // Re-apply any persisted zoom on mount — without re-persisting/syncing it.
    apply(zoom, false);

    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      // Stop the WebView's own page zoom / scroll from also firing.
      e.preventDefault();
      apply(zoom - e.deltaY * WHEEL_STEP);
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      switch (e.key) {
        case '+':
        case '=': // same physical key without Shift
          e.preventDefault();
          apply(zoom + KEY_STEP);
          break;
        case '-':
        case '_':
          e.preventDefault();
          apply(zoom - KEY_STEP);
          break;
        case '0':
          e.preventDefault();
          apply(1);
          break;
        default:
          break;
      }
    };

    // `passive: false` is required so `preventDefault()` on the wheel event
    // actually suppresses the native zoom/scroll.
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
