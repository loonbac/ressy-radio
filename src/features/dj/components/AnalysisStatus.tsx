import { useDjStore } from '../../../stores/djStore';
import { useT } from '../../../i18n/I18nProvider';
import styles from '../dj.module.css';

/**
 * AnalysisStatus — compact status panel for the background analysis pipeline.
 *
 * Reads three fields from `djStore.analysisProgress`:
 * - `queueLength` — how many tracks are still waiting to be analyzed
 * - `processedCount` — how many have been analyzed so far
 * - `lastAnalyzed` — `{ trackId, bpm, key }` snapshot of the most recent
 *   completion, or `null` until the first track finishes
 *
 * The "last analyzed" row shows `{track}` (trackId for now; PR-6 will
 * resolve to title/artist via `libraryStore.tracksById`) plus BPM and key.
 *
 * When `processedCount === 0` AND `lastAnalyzed === null` the panel renders
 * the idle placeholder so the user understands the queue is empty.
 */
export interface AnalysisStatusProps {
  /** Optional override for the `lastAnalyzed.trackId` display — typically
   *  the resolved title from `libraryStore.tracksById`. Falls back to the
   *  raw track id when not provided. */
  lastTrackLabel?: string;
}

function AnalysisStatus({ lastTrackLabel }: AnalysisStatusProps) {
  const t = useT();
  const analysisProgress = useDjStore((s) => s.analysisProgress);

  const isIdle =
    analysisProgress.processedCount === 0 && analysisProgress.lastAnalyzed === null;

  const lastTrackDisplay = lastTrackLabel ?? analysisProgress.lastAnalyzed?.trackId ?? '';

  return (
    <div
      className={styles.analysis}
      role="status"
      aria-live="polite"
      data-testid="dj-analysis-status"
      data-idle={isIdle ? 'true' : 'false'}
    >
      <div className={styles.analysisHeader}>
        <span>{t.dj.analysis.label}</span>
      </div>

      <div className={styles.analysisRow} data-testid="dj-analysis-queue-row">
        <span className={styles.analysisRowLabel}>{t.dj.analysis.queue(analysisProgress.queueLength)}</span>
        <span className={styles.analysisRowValue}>{analysisProgress.queueLength}</span>
      </div>

      <div className={styles.analysisRow} data-testid="dj-analysis-processed-row">
        <span className={styles.analysisRowLabel}>{t.dj.analysis.processed(analysisProgress.processedCount)}</span>
        <span className={styles.analysisRowValue}>{analysisProgress.processedCount}</span>
      </div>

      {isIdle ? (
        <div className={styles.analysisIdle} data-testid="dj-analysis-idle">
          {t.dj.analysis.idle}
        </div>
      ) : analysisProgress.lastAnalyzed !== null ? (
        <div className={`${styles.analysisRow} ${styles.analysisLast}`} data-testid="dj-analysis-last">
          <span className={styles.analysisLast}>
            {t.dj.analysis.lastAnalyzed(
              lastTrackDisplay,
              analysisProgress.lastAnalyzed.bpm,
              analysisProgress.lastAnalyzed.key,
            )}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export default AnalysisStatus;