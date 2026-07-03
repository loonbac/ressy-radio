import { usePlayerStore } from '../../stores/playerStore';

/**
 * Playback hand-off across an update reload.
 *
 * Applying new app code requires a full page reload (the browser can't swap
 * running JS). To make that reload feel seamless, we stash the current track +
 * position + play state right before reloading and restore it on the next load,
 * so the music resumes where it left off instead of starting over.
 */
const KEY = 'musica.resumeAfterUpdate';

export interface ResumeState {
  trackId: string;
  position: number;
  playing: boolean;
}

/** Save the current playback position so the post-reload app can resume it. */
export function saveResumeState(): void {
  try {
    const p = usePlayerStore.getState();
    if (!p.currentTrackId) return;
    const state: ResumeState = {
      trackId: p.currentTrackId,
      position: p.positionSeconds,
      playing: p.playbackState === 'playing',
    };
    window.sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable — resume just won't happen, no harm */
  }
}

/** Read + clear the saved resume state (call once on app load). */
export function consumeResumeState(): ResumeState | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(KEY);
    const d = JSON.parse(raw) as Partial<ResumeState>;
    if (typeof d.trackId === 'string') {
      return {
        trackId: d.trackId,
        position: typeof d.position === 'number' ? d.position : 0,
        playing: d.playing === true,
      };
    }
  } catch {
    /* ignore malformed state */
  }
  return null;
}
