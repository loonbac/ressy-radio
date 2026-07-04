import { useCallback, useEffect } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import Icon from '../../../components/common/Icon';
import { useLibraryStore } from '../../../stores/libraryStore';
import { useTrackAnalysis } from '../../dj/useTrackAnalysis';
import { formatTime } from '../../../utils/format';
import { useAnimatedClose } from '../../../utils/useAnimatedClose';
import styles from './trackDetails.module.css';

/**
 * TrackDetailsModal — file metadata + server analysis for one track.
 *
 * Self-contained: reads the full `Track` from the library store and the
 * analysis record (BPM / key / Camelot) from the DJ store, so the caller only
 * passes a `trackId`. Dismisses on the close button, backdrop, or Escape.
 */
export interface TrackDetailsModalProps {
  trackId: string;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

function TrackDetailsModal({ trackId, onClose }: TrackDetailsModalProps) {
  const t = useT();
  const { closing, requestClose } = useAnimatedClose(onClose);
  const track = useLibraryStore((s) => s.tracksById[trackId]);
  const analysis = useTrackAnalysis(trackId);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      }
    },
    [requestClose],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  if (!track) return null;

  const remote = track.fileRef.kind === 'remote' ? track.fileRef : undefined;
  const md = t.details;

  const rows: Array<{ label: string; value: string }> = [
    { label: md.title, value: track.title || '—' },
    { label: md.artist, value: track.artists.join(', ') || '—' },
    { label: md.album, value: track.album || '—' },
  ];
  if (track.albumArtist) rows.push({ label: md.albumArtist, value: track.albumArtist });
  if (track.year) rows.push({ label: md.year, value: String(track.year) });
  if (track.trackNumber)
    rows.push({
      label: md.trackNumber,
      value: track.discNumber ? `${track.discNumber} · ${track.trackNumber}` : String(track.trackNumber),
    });
  if (track.genre && track.genre.length > 0)
    rows.push({ label: md.genre, value: track.genre.join(', ') });
  rows.push({ label: md.duration, value: formatTime(track.durationSeconds) });
  if (remote?.suffix || remote?.contentType)
    rows.push({ label: md.format, value: (remote.suffix ?? remote.contentType ?? '').toUpperCase() });
  if (remote?.bitrate) rows.push({ label: md.bitrate, value: `${remote.bitrate} kbps` });
  if (remote && remote.size > 0) rows.push({ label: md.size, value: formatBytes(remote.size) });

  return (
    <div className={`${styles.backdrop} ${closing ? 'anim-fade-out' : 'anim-fade-in'}`} role="presentation" onClick={requestClose} data-testid="track-details-backdrop">
      <div
        className={`${styles.modal} ${closing ? 'anim-scale-out' : 'anim-scale-in'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="track-details-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="track-details-modal"
      >
        <header className={styles.header}>
          <h2 className={styles.title} id="track-details-title">
            {track.title}
          </h2>
          <button
            type="button"
            className={styles.dismiss}
            onClick={requestClose}
            aria-label={t.settings.dismiss}
            data-testid="track-details-dismiss"
          >
            <Icon name="x" size={18} aria-hidden />
          </button>
        </header>

        <div className={styles.body}>
          <section className={styles.section}>
            <span className={styles.sectionLabel}>{md.metadata}</span>
            <dl className={styles.grid}>
              {rows.map((row) => (
                <div className={styles.row} key={row.label}>
                  <dt className={styles.rowLabel}>{row.label}</dt>
                  <dd className={styles.rowValue}>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={styles.section}>
            <span className={styles.sectionLabel}>{md.analysis}</span>
            {analysis ? (
              <div className={styles.analysisReady} data-testid="track-details-analyzed">
                <span className={styles.analyzedBadge}>
                  <Icon name="check" size={14} aria-hidden />
                  {md.analyzed}
                </span>
                <dl className={styles.grid}>
                  <div className={styles.row}>
                    <dt className={styles.rowLabel}>{md.bpm}</dt>
                    <dd className={styles.rowValue}>{Math.round(analysis.bpm)}</dd>
                  </div>
                  <div className={styles.row}>
                    <dt className={styles.rowLabel}>{md.key}</dt>
                    <dd className={styles.rowValue}>
                      {analysis.key} <span className={styles.camelot}>{analysis.camelot}</span>
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className={styles.analysisPending} data-testid="track-details-analyzing">
                {md.analyzing}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default TrackDetailsModal;
