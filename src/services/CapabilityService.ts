import type { BrowserCapabilities } from './serviceTypes';

/**
 * CapabilityService
 * -----------------
 * One-shot, cached detection of browser capabilities required by the player.
 *
 * Each `detect()` call returns the same object — the result is memoized on the
 * singleton. Consumers should call `detect()` once at startup and react to the
 * returned `BrowserCapabilities` (e.g. set `compatibility` on the playerStore,
 * decide which SourcePicker copy to show).
 *
 * SSR-safe: every browser-API probe is guarded by `typeof window !== 'undefined'`,
 * so importing this module in a Node environment does not throw.
 */
export class CapabilityService {
  private static instance: CapabilityService;
  private cached?: BrowserCapabilities;

  static getInstance(): CapabilityService {
    if (!CapabilityService.instance) {
      CapabilityService.instance = new CapabilityService();
    }
    return CapabilityService.instance;
  }

  /**
   * Detect and return the platform's browser capabilities. The result is
   * cached after the first call; subsequent calls return the same reference.
   *
   * The five probed features are:
   * - `flac`              — `<audio>.canPlayType('audio/flac' | 'audio/x-flac' | 'audio/ogg; codecs="flac"')`
   * - `webAudio`          — `window.AudioContext`
   * - `directoryPicker`   — `window.showDirectoryPicker`
   * - `webkitDirectoryInput` — `<input>` has the `webkitdirectory` property
   * - `reducedMotion`     — `matchMedia('(prefers-reduced-motion: reduce)')`
   */
  detect(): BrowserCapabilities {
    if (this.cached) return this.cached;

    const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

    // FLAC support detection — probe all three common MIME shapes. Some browsers
    // report 'probably' for one and '' for another, so we OR across them rather
    // than checking a single MIME string.
    let flac = false;
    if (isBrowser) {
      const audio = document.createElement('audio');
      flac =
        audio.canPlayType('audio/flac') !== '' ||
        audio.canPlayType('audio/x-flac') !== '' ||
        audio.canPlayType('audio/ogg; codecs="flac"') !== '';
    }

    // Web Audio API — required for crossfade + analyser.
    const webAudio = isBrowser && typeof window.AudioContext !== 'undefined';

    // Directory picker — required for the primary file-selection path.
    const directoryPicker = isBrowser && typeof window.showDirectoryPicker !== 'undefined';

    // webkitdirectory input — required for the first fallback.
    const webkitDirectoryInput = isBrowser && 'webkitdirectory' in document.createElement('input');

    // Reduced motion — read once and cache the boolean.
    const reducedMotion =
      isBrowser && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.cached = {
      flac,
      webAudio,
      directoryPicker,
      webkitDirectoryInput,
      reducedMotion,
    };
    return this.cached;
  }
}