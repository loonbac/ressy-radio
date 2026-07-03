import { useDjStore } from '../../stores/djStore';
import type { AnalyzedTrackRecord } from '../../stores/djStore';

/**
 * Read the server analysis record (BPM / key / Camelot) for a track id, or
 * `undefined` if the server hasn't analysed it yet. `loadServerAnalysis` keys
 * `djStore.analysisByPath` by `Track.id`, so this is a direct lookup — and it
 * re-renders only when *that* track's record changes.
 */
export function useTrackAnalysis(trackId: string): AnalyzedTrackRecord | undefined {
  return useDjStore((s) => s.analysisByPath[trackId]);
}
