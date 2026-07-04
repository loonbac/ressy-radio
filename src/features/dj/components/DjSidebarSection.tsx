import { useCallback } from 'react';
import { useDjStore } from '../../../stores/djStore';
import { useT } from '../../../i18n/I18nProvider';
import { playerController } from '../../player/playerController';
import DjToggle from './DjToggle';
import CrossfadePreview from './CrossfadePreview';
import AnalysisStatus from './AnalysisStatus';
import NormalizeToggle from './NormalizeToggle';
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
 *   4. "Skip transition"  — calls `playerController.cancelCurrentCrossfade()`
 *                           when an Auto-DJ crossfade is in flight. The
 *                           button is always rendered when Auto-DJ is on;
 *                           the click is a no-op when there is no
 *                           in-flight transition (so the user can spam-
 *                           click safely and the affordance is
 *                           discoverable without per-tick store churn).
 *
 * (The old "show server QR" modal was removed: phone clients are configured
 * from Settings → mobile apps with a per-user username + password instead.)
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
  const isAutoDjEnabled = useDjStore((s) => s.isAutoDjEnabled);

  const handleSkipTransition = useCallback((): void => {
    // No-op (returns false) when no Auto-DJ crossfade is in flight; the
    // button is unconditionally rendered when Auto-DJ is enabled because
    // exposing a transient "is crossfade active" flag in the store would
    // churn selectors for a millisecond-scale UI hint.
    playerController.cancelCurrentCrossfade();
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
      <NormalizeToggle />
      <AnalysisStatus />

      {isAutoDjEnabled ? (
        <button
          type="button"
          className={styles.qrButton}
          onClick={handleSkipTransition}
          aria-label={t.dj.skipTransition.aria}
          data-testid="dj-skip-transition"
        >
          {t.dj.skipTransition.label}
        </button>
      ) : null}
    </section>
  );
}

export default DjSidebarSection;
