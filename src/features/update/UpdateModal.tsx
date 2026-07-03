import { useCallback, useEffect, useState } from 'react';
import Icon from '../../components/common/Icon';
import appCharacter from '../../assets/app-character.png';
import { useVersionCheck } from './useVersionCheck';
import { saveResumeState } from './sessionResume';
import styles from './updateModal.module.css';

/**
 * UpdateGate — watches for a newer deployed version and shows a floating modal
 * (logo + version + changelog) to every user on the page. The update applies
 * automatically: a 10 s countdown reloads the page (loading the new bundle), or
 * the user can apply now or defer with "Ahora no".
 */
const COUNTDOWN_SECS = 30;

function UpdateGate() {
  const update = useVersionCheck();
  // Track the version we've dismissed so we don't nag again for the same one.
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  if (!update || update.version === dismissedVersion) return null;
  return (
    <UpdateModal
      version={update.version}
      changelog={update.changelog}
      onDismiss={() => setDismissedVersion(update.version)}
    />
  );
}

interface UpdateModalProps {
  version: string;
  changelog: string[];
  onDismiss: () => void;
}

function UpdateModal({ version, changelog, onDismiss }: UpdateModalProps) {
  const [remaining, setRemaining] = useState(COUNTDOWN_SECS);

  const reload = useCallback((): void => {
    // Hand off the current track + position so the reloaded app resumes it.
    saveResumeState();
    window.location.reload();
  }, []);

  // Countdown → auto-apply (reload) at zero.
  useEffect(() => {
    const id = window.setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          window.clearInterval(id);
          reload();
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [reload]);

  return (
    <div className={styles.wrap} role="dialog" aria-modal="false" aria-label="Nueva versión" data-testid="update-modal">
      <div className={styles.card}>
        <button
          type="button"
          className={styles.close}
          onClick={onDismiss}
          aria-label="Cerrar"
          data-testid="update-dismiss"
        >
          <Icon name="x" size={16} aria-hidden />
        </button>

        <div className={styles.head}>
          <img src={appCharacter} alt="" className={styles.logo} />
          <div>
            <div className={styles.title}>¡Nueva versión!</div>
            <div className={styles.version}>Ressy-Radio v{version}</div>
          </div>
        </div>

        {changelog.length > 0 ? (
          <ul className={styles.changelog}>
            {changelog.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        ) : null}

        <div className={styles.actions}>
          <button type="button" className={styles.updateNow} onClick={reload} data-testid="update-now">
            Actualizar ahora ({remaining})
          </button>
          <button type="button" className={styles.later} onClick={onDismiss}>
            Ahora no
          </button>
        </div>
      </div>
    </div>
  );
}

export default UpdateGate;
