import { useCallback, useEffect, useState } from 'react';
import Icon from '../../components/common/Icon';
import appCharacter from '../../assets/app-character.png';
import { useVersionCheck } from './useVersionCheck';
import { saveResumeState } from './sessionResume';
import { useAnimatedClose } from '../../utils/useAnimatedClose';
import styles from './updateModal.module.css';

/**
 * UpdateGate — watches the deployed version and shows one of two modals:
 *
 * - Update pending (user is on a stale bundle): floating bottom-right modal
 *   with a countdown that reloads the page to apply the update, same as before.
 * - Fresh visit on the current version: centered "what's new" modal with the
 *   changelog, shown only to users who haven't seen this version's notes yet.
 *
 * Either modal, once closed (or the update applied), persists the version to
 * `localStorage` so that user never sees this version's changelog again —
 * including after the update modal's reload lands them on the new bundle.
 */
const COUNTDOWN_SECS = 30;
const SEEN_VERSION_KEY = 'musica.lastSeenVersion';

function getSeenVersion(): string | null {
  try {
    return window.localStorage.getItem(SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}

function markVersionSeen(version: string): void {
  try {
    window.localStorage.setItem(SEEN_VERSION_KEY, version);
  } catch {
    /* private mode / storage unavailable — modal just re-shows next visit */
  }
}

function UpdateGate() {
  const status = useVersionCheck();
  // Session-level dismissal: covers storage-unavailable environments and lets
  // the pending-update modal stay dismissed for this visit only.
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [seenVersion, setSeenVersion] = useState<string | null>(getSeenVersion);

  if (!status || status.version === dismissedVersion) return null;

  const dismiss = (): void => {
    markVersionSeen(status.version);
    setSeenVersion(status.version);
    setDismissedVersion(status.version);
  };

  if (status.isNewer) {
    return (
      <UpdateModal
        version={status.version}
        changelog={status.changelog}
        onDismiss={dismiss}
      />
    );
  }

  if (status.version === seenVersion || status.changelog.length === 0) return null;
  return (
    <WhatsNewModal
      version={status.version}
      changelog={status.changelog}
      onClose={dismiss}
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
  const { closing, requestClose } = useAnimatedClose(onDismiss);

  const reload = useCallback((): void => {
    // They saw this version's changelog here — don't repeat it after reload.
    markVersionSeen(version);
    // Hand off the current track + position so the reloaded app resumes it.
    saveResumeState();
    window.location.reload();
  }, [version]);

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
    <div className={`${styles.wrap} ${closing ? 'anim-fade-out' : 'anim-rise-in'}`} role="dialog" aria-modal="false" aria-label="Nueva versión" data-testid="update-modal">
      <div className={styles.card}>
        <button
          type="button"
          className={styles.close}
          onClick={requestClose}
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
          <button type="button" className={styles.later} onClick={requestClose}>
            Ahora no
          </button>
        </div>
      </div>
    </div>
  );
}

interface WhatsNewModalProps {
  version: string;
  changelog: string[];
  onClose: () => void;
}

function WhatsNewModal({ version, changelog, onClose }: WhatsNewModalProps) {
  const { closing, requestClose } = useAnimatedClose(onClose);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestClose]);

  return (
    <div
      className={`${styles.overlay} ${closing ? 'anim-fade-out' : 'anim-fade-in'}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
      data-testid="whats-new-overlay"
    >
      <div
        className={`${styles.card} ${styles.centerCard} ${closing ? 'anim-scale-out' : 'anim-scale-in'}`}
        role="dialog"
        aria-modal="true"
        aria-label="Novedades de la versión"
        data-testid="whats-new-modal"
      >
        <button
          type="button"
          className={styles.close}
          onClick={requestClose}
          aria-label="Cerrar"
          data-testid="whats-new-dismiss"
        >
          <Icon name="x" size={16} aria-hidden />
        </button>

        <div className={styles.centerHead}>
          <img src={appCharacter} alt="" className={styles.bigLogo} />
          <div className={styles.title}>Novedades</div>
          <div className={styles.version}>Ressy-Radio v{version}</div>
        </div>

        <ul className={styles.changelog}>
          {changelog.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.updateNow}
            onClick={requestClose}
            autoFocus
            data-testid="whats-new-ok"
          >
            ¡Entendido!
          </button>
        </div>
      </div>
    </div>
  );
}

export default UpdateGate;
