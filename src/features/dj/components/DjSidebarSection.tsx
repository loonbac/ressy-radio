import { useCallback, useState } from 'react';
import { useDjStore } from '../../../stores/djStore';
import { useT } from '../../../i18n/I18nProvider';
import DjToggle from './DjToggle';
import CrossfadePreview from './CrossfadePreview';
import AnalysisStatus from './AnalysisStatus';
import QrServerPanel from './QrServerPanel';
import styles from '../dj.module.css';

/**
 * DjSidebarSection — Auto-DJ control block injected into `NavigationSidebar`.
 *
 * Composes the four small DJ components into a single React node the
 * sidebar can drop between the playlist list and the footer:
 *
 *   1. `DjToggle`         — flips `djStore.isAutoDjEnabled`.
 *   2. `CrossfadePreview` — 5–20s slider bound to `djStore.crossfadeDurationSec`.
 *   3. `AnalysisStatus`   — live analysis progress from `djStore.analysisProgress`.
 *   4. "Open server"      — opens the `QrServerPanel` modal so the user can
 *                           scan the Subsonic URL with a phone client.
 *
 * The section is a leaf composition: it owns the open/closed state for the
 * QR modal but reads everything else from `djStore`. The sidebar still
 * composes around it (the prop is just a `ReactNode`) so the sidebar itself
 * stays store-agnostic.
 *
 * Feature-flagged: when `VITE_ENABLE_AUTO_DJ === 'false'` the entire section
 * short-circuits to `null` so the sidebar renders unchanged in builds where
 * Auto-DJ is disabled.
 */
export interface DjSidebarSectionProps {
  /** When `true`, the inner `DjToggle` is rendered disabled (still visible). */
  toggleDisabled?: boolean;
}

function DjSidebarSection({ toggleDisabled = false }: DjSidebarSectionProps) {
  const t = useT();
  const [qrOpen, setQrOpen] = useState(false);
  // Read serverInfo from the store so the modal can show the real URL once
  // the Rust server has bound a port. The section re-renders when the store
  // updates, so port-fallback events refresh the QR transparently.
  const serverInfo = useDjStore((s) => s.serverInfo);

  const openQr = useCallback((): void => {
    setQrOpen(true);
  }, []);

  const closeQr = useCallback((): void => {
    setQrOpen(false);
  }, []);

  if (import.meta.env.VITE_ENABLE_AUTO_DJ === 'false') {
    return null;
  }

  return (
    <section
      className={styles.djSection}
      aria-label={t.dj.sectionTitle}
      data-testid="dj-sidebar-section"
    >
      <header className={styles.djSectionHeader}>
        <span>{t.dj.sectionTitle}</span>
      </header>

      <DjToggle disabled={toggleDisabled} />
      <CrossfadePreview disabled={toggleDisabled} />
      <AnalysisStatus />

      <button
        type="button"
        className={styles.qrButton}
        onClick={openQr}
        aria-label={t.dj.server.openAria}
        data-testid="dj-open-server"
      >
        {t.dj.server.open}
      </button>

      {qrOpen ? (
        <QrServerPanel serverInfo={serverInfo} onDismiss={closeQr} />
      ) : null}
    </section>
  );
}

export default DjSidebarSection;
