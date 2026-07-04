import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import Icon from '../../components/common/Icon';
import LanguageSelector from '../../components/common/LanguageSelector';
import DjSidebarSection from '../dj/components/DjSidebarSection';
import AccentColorPicker from './AccentColorPicker';
import MobileAppsSection from './MobileAppsSection';
import { fetchSession, getCachedSession, type SessionUser } from '../../services/session';
import { useAnimatedClose } from '../../utils/useAnimatedClose';
import styles from './settings.module.css';

/**
 * SettingsPanel — modal that gathers every configurable option in one place
 * (language + the Auto-DJ / crossfade / loudness-normalizer / server block)
 * so the navigation sidebar stays focused on navigation + playlists.
 *
 * Dismisses on the close button, a backdrop click, or Escape. The DJ controls
 * and the language selector are store-driven / context-driven components, so
 * the panel just composes them — it owns no settings state itself.
 */
export interface SettingsPanelProps {
  onClose: () => void;
}

function SettingsPanel({ onClose }: SettingsPanelProps) {
  const t = useT();
  // Exit animation: every close path goes through `requestClose`, which plays
  // the *-out classes and unmounts (real onClose) when they finish.
  const { closing, requestClose } = useAnimatedClose(onClose);

  // Web session (Discord). `null` = no server session (e.g. Tauri desktop, or
  // login not configured) → the account block stays hidden. The module-level
  // cache (primed at boot) makes the block render instantly; the effect just
  // revalidates in the background.
  const [account, setAccount] = useState<SessionUser | null>(() => getCachedSession() ?? null);
  useEffect(() => {
    let alive = true;
    void fetchSession().then((user) => {
      if (alive) setAccount(user);
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleLogout = useCallback((): void => {
    void fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }).finally(() => {
      // Land on the login/intro page (exempt from the auth gate).
      window.location.href = '/auth/login';
    });
  }, []);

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
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  return (
    <div
      className={`${styles.backdrop} ${closing ? 'anim-fade-out' : 'anim-fade-in'}`}
      role="presentation"
      onClick={requestClose}
      data-testid="settings-backdrop"
    >
      <div
        className={`${styles.modal} ${closing ? 'anim-scale-out' : 'anim-scale-in'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
        data-testid="settings-modal"
      >
        <header className={styles.header}>
          <h2 className={styles.title} id="settings-title">
            {t.settings.title}
          </h2>
          <button
            type="button"
            className={styles.dismiss}
            onClick={requestClose}
            aria-label={t.settings.dismiss}
            data-testid="settings-dismiss"
          >
            <Icon name="x" size={18} aria-hidden />
          </button>
        </header>

        {/* Two-column layout: general settings on the left; the mobile
            (third-party Subsonic app) panel on the right. The right column
            hides itself (and the modal narrows back) when there is no web
            session or the server lacks the endpoint — see `.colAside`. */}
        <div className={styles.body}>
          <div className={styles.colMain}>
            <section className={styles.section}>
              <span className={styles.sectionLabel}>{t.settings.language}</span>
              <LanguageSelector />
            </section>

            <section className={styles.section}>
              <span className={styles.sectionLabel}>{t.settings.accentColor}</span>
              <AccentColorPicker />
            </section>

            {/* Auto-DJ / crossfade / normalizer / analysis / server — the whole
                DJ control block, store-driven, relocated out of the sidebar. */}
            <DjSidebarSection />

            {account && (
              <section className={styles.section}>
                <span className={styles.sectionLabel}>{t.settings.account}</span>
                <div className={styles.accountRow}>
                  <span className={styles.accountName} data-testid="account-name">
                    {account.name}
                  </span>
                  <button
                    type="button"
                    className={styles.logoutButton}
                    onClick={handleLogout}
                    data-testid="logout-button"
                  >
                    <Icon name="log-out" size={16} aria-hidden />
                    {t.settings.logout}
                  </button>
                </div>
              </section>
            )}
          </div>

          <aside className={styles.colAside}>{account && <MobileAppsSection />}</aside>
        </div>
      </div>
    </div>
  );
}

export default SettingsPanel;
