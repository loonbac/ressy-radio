import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../i18n/I18nProvider';
import Icon from '../../components/common/Icon';
import {
  deleteSubsonicCreds,
  fetchSubsonicCreds,
  getCachedSubsonicCreds,
  saveSubsonicCreds,
} from '../../services/subsonicCreds';
import settingsStyles from './settings.module.css';
import styles from './mobileApps.module.css';

/**
 * MobileAppsSection — Settings block where the user configures the credential
 * that Subsonic mobile apps use to connect to this server.
 *
 * The username is COMPOSED: `<discord-prefix>@<chosen-suffix>` — the prefix
 * (derived from the Discord name) is fixed and shown as a chip; the user only
 * picks the part after the `@`. Two views:
 *
 *   - Setup (not configured): prefix chip + suffix input + password → save.
 *   - Saved: "guardado correctamente" summary with the full username (+copy),
 *     the server address, a change-password flow (any time — the password is
 *     stored encrypted server-side and never displayed), and remove access.
 */
function MobileAppsSection() {
  const t = useT();

  // Render optimistically (no flash-of-nothing while the round-trip is in
  // flight): only `false` — a confirmed missing endpoint — hides the section.
  // The module cache seeds the fields so reopening Settings is instant.
  const [available, setAvailable] = useState<boolean | undefined>(() => {
    const cachedCreds = getCachedSubsonicCreds();
    return cachedCreds === null ? false : cachedCreds ? true : undefined;
  });
  const [configured, setConfigured] = useState(
    () => getCachedSubsonicCreds()?.configured ?? false,
  );
  const [prefix, setPrefix] = useState(() => getCachedSubsonicCreds()?.prefix ?? '');
  const [username, setUsername] = useState(() => getCachedSubsonicCreds()?.username ?? '');

  const [suffix, setSuffix] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [copied, setCopied] = useState<'server' | 'user' | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchSubsonicCreds().then((creds) => {
      if (!alive) return;
      if (!creds) {
        setAvailable(false);
        return;
      }
      setAvailable(true);
      setConfigured(creds.configured);
      setPrefix(creds.prefix ?? '');
      setUsername(creds.username ?? '');
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleSave = useCallback(
    async (suffixToSend: string) => {
      setBusy(true);
      setMessage(null);
      const result = await saveSubsonicCreds(suffixToSend, password);
      setBusy(false);
      if (!result.ok) {
        setMessage({ text: result.error, error: true });
        return;
      }
      const wasPasswordChange = suffixToSend === '';
      setConfigured(true);
      setUsername(result.username);
      setPassword('');
      setSuffix('');
      setChangingPassword(false);
      setMessage({
        text: wasPasswordChange ? t.settings.mobilePasswordChanged : t.settings.mobileSaved,
        error: false,
      });
    },
    [password, t],
  );

  const handleRemove = useCallback(async () => {
    if (!window.confirm(t.settings.mobileRemoveConfirm)) return;
    setBusy(true);
    const ok = await deleteSubsonicCreds();
    setBusy(false);
    if (ok) {
      setConfigured(false);
      setUsername('');
      setSuffix('');
      setPassword('');
      setChangingPassword(false);
      setMessage(null);
    }
  }, [t]);

  const copy = useCallback((what: 'server' | 'user', text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    });
  }, []);

  if (available === false) return null;

  const passwordOk = password.length >= 6;
  const suffixOk = suffix.trim().length >= 2;

  const passwordField = (label: string) => (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.inputRow}>
        <input
          type={showPassword ? 'text' : 'password'}
          className={styles.input}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          maxLength={128}
          data-testid="mobile-password"
        />
        <button
          type="button"
          className={styles.smallButton}
          onClick={() => setShowPassword((v) => !v)}
          aria-label={showPassword ? t.settings.mobileHidePassword : t.settings.mobileShowPassword}
        >
          {showPassword ? '🙈' : '👁'}
        </button>
      </div>
    </div>
  );

  const serverRow = (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{t.settings.mobileServer}</span>
      <div className={styles.inputRow}>
        <code className={styles.valueBox} data-testid="mobile-server-url">
          {window.location.origin}
        </code>
        <button
          type="button"
          className={styles.smallButton}
          onClick={() => copy('server', window.location.origin)}
        >
          {copied === 'server' ? t.settings.mobileCopied : t.settings.mobileCopy}
        </button>
      </div>
    </div>
  );

  return (
    <section className={settingsStyles.section} data-testid="mobile-apps-section">
      <span className={settingsStyles.sectionLabel}>{t.settings.mobileApps}</span>

      {!configured ? (
        /* ------------------------- Setup view ------------------------- */
        <div className={`${styles.stack} anim-rise-in`} data-testid="mobile-setup">
          <p className={styles.hint}>{t.settings.mobileAppsHint}</p>
          {serverRow}

          <div className={styles.field}>
            <span className={styles.fieldLabel}>{t.settings.mobileUsername}</span>
            <div className={styles.inputRow}>
              <span className={styles.prefixChip} data-testid="mobile-prefix">
                {prefix ? `${prefix}@` : '…@'}
              </span>
              <input
                type="text"
                className={styles.input}
                value={suffix}
                onChange={(e) => setSuffix(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                maxLength={24}
                placeholder="movil"
                data-testid="mobile-suffix"
              />
            </div>
          </div>

          {passwordField(t.settings.mobilePassword)}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.saveButton}
              onClick={() => void handleSave(suffix.trim())}
              disabled={!suffixOk || !passwordOk || busy}
              data-testid="mobile-save"
            >
              {t.settings.mobileSave}
            </button>
          </div>
        </div>
      ) : (
        /* ------------------------- Saved view ------------------------- */
        <div className={`${styles.stack} anim-rise-in`} data-testid="mobile-saved">
          <div className={styles.savedHead}>
            <Icon name="check" size={16} aria-hidden />
            <span className={styles.savedTitle} data-testid="mobile-saved-title">
              {t.settings.mobileSavedTitle}
            </span>
          </div>

          <div className={styles.field}>
            <span className={styles.fieldLabel}>{t.settings.mobileUsername}</span>
            <div className={styles.inputRow}>
              <code className={styles.valueBox} data-testid="mobile-username-value">
                {username}
              </code>
              <button
                type="button"
                className={styles.smallButton}
                onClick={() => copy('user', username)}
              >
                {copied === 'user' ? t.settings.mobileCopied : t.settings.mobileCopy}
              </button>
            </div>
          </div>

          {serverRow}

          <p className={styles.hint}>{t.settings.mobileSavedNote}</p>

          {changingPassword ? (
            <div className={`${styles.stack} anim-rise-in`} data-testid="mobile-change-form">
              {passwordField(t.settings.mobileNewPassword)}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.saveButton}
                  onClick={() => void handleSave('')}
                  disabled={!passwordOk || busy}
                  data-testid="mobile-save-password"
                >
                  {t.settings.mobileSave}
                </button>
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() => {
                    setChangingPassword(false);
                    setPassword('');
                  }}
                >
                  {t.settings.mobileCancel}
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.smallButton}
                onClick={() => setChangingPassword(true)}
                data-testid="mobile-change-password"
              >
                {t.settings.mobileChangePassword}
              </button>
              <button
                type="button"
                className={styles.removeButton}
                onClick={() => void handleRemove()}
                disabled={busy}
                data-testid="mobile-remove"
              >
                {t.settings.mobileRemove}
              </button>
            </div>
          )}
        </div>
      )}

      {message ? (
        <p
          className={`${message.error ? styles.messageError : styles.messageOk} anim-rise-in`}
          data-testid="mobile-message"
        >
          {message.text}
        </p>
      ) : null}
    </section>
  );
}

export default MobileAppsSection;
