import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { SubsonicServerInfo } from '../../../types/subsonic';
import { useT } from '../../../i18n/I18nProvider';
import styles from '../dj.module.css';

/**
 * QrServerPanel — slide-in modal showing the Subsonic server URL + QR code.
 *
 * Renders:
 * - Title bar with a dismiss button
 * - The QR code as an inline `<img src="data:image/png;base64,..." />` so it
 *   can be scanned directly from the screen by Symfonium
 * - The literal URL in a monospace block (selectable for copy-paste)
 * - A copy-to-clipboard button using the Clipboard API
 * - The instructions copy from the i18n table
 *
 * The component is fully controlled — it accepts the `SubsonicServerInfo`
 * and an `onDismiss` callback as props. `null` info renders a placeholder.
 *
 * QR generation: `qrcode.toDataURL` is async and returns a base64 PNG. We
 * hold the data URL in local state and re-generate when the URL changes.
 */
export interface QrServerPanelProps {
  /** Server info (port + URL). `null` when the Rust server hasn't bound yet. */
  serverInfo: SubsonicServerInfo | null;
  /** Fired when the user dismisses the panel (clicking the X, the backdrop,
   *  the close button, or pressing Escape). */
  onDismiss: () => void;
}

async function buildQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 400,
    color: {
      dark: '#09080a',
      light: '#d8cfcc',
    },
  });
}

function QrServerPanel({ serverInfo, onDismiss }: QrServerPanelProps) {
  const t = useT();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (serverInfo === null) {
      setQrDataUrl(null);
      setQrError(null);
      return () => {
        cancelled = true;
      };
    }
    setQrError(null);
    setQrDataUrl(null);
    buildQrDataUrl(serverInfo.url)
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setQrError(err instanceof Error ? err.message : 'QR generation failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [serverInfo]);

  const handleCopy = useCallback(async (): Promise<void> => {
    if (serverInfo === null) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(serverInfo.url);
      } else {
        // Fallback: select + document.execCommand (legacy browsers / jsdom).
        const ta = document.createElement('textarea');
        ta.value = serverInfo.url;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          /* fallback best-effort */
        }
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied — leave `copied=false` so the button shows the
      // normal label.
    }
  }, [serverInfo]);

  const handleBackdropClick = useCallback((): void => {
    onDismiss();
  }, [onDismiss]);

  const handleModalClick = useCallback((event: React.MouseEvent<HTMLDivElement>): void => {
    // Stop propagation so clicks inside the modal don't trigger the
    // backdrop dismiss handler.
    event.stopPropagation();
  }, []);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onDismiss();
      }
    },
    [onDismiss],
  );

  // Document-level Escape handler — modals should dismiss on Escape
  // regardless of which descendant has focus, so we attach at the window.
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  return (
    <div
      className={styles.qrModalBackdrop}
      role="presentation"
      onClick={handleBackdropClick}
      data-testid="dj-qr-modal-backdrop"
    >
      <div
        className={styles.qrModal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dj-qr-modal-title"
        onClick={handleModalClick}
        data-testid="dj-qr-modal"
      >
        <header className={styles.qrModalHeader}>
          <h2 className={styles.qrModalTitle} id="dj-qr-modal-title">
            {t.dj.server.title}
          </h2>
          <button
            type="button"
            className={styles.qrModalDismiss}
            onClick={onDismiss}
            aria-label={t.dj.server.dismiss}
            data-testid="dj-qr-modal-dismiss"
          >
            ×
          </button>
        </header>

        <div className={styles.qrFrame} data-testid="dj-qr-frame">
          {serverInfo === null ? (
            <div className={styles.qrFramePlaceholder}>{t.dj.server.starting}</div>
          ) : qrError !== null ? (
            <div className={styles.qrFramePlaceholder} data-testid="dj-qr-error">
              {qrError}
            </div>
          ) : qrDataUrl === null ? (
            <div className={styles.qrFramePlaceholder}>…</div>
          ) : (
            <img
              src={qrDataUrl}
              alt={`QR for ${serverInfo.url}`}
              data-testid="dj-qr-image"
            />
          )}
        </div>

        <div className={styles.qrUrlRow}>
          <code className={styles.qrUrl} data-testid="dj-qr-url">
            {serverInfo === null ? '—' : t.dj.server.url(serverInfo.url)}
          </code>
          <button
            type="button"
            className={[styles.qrCopyButton, copied ? styles.qrCopyButtonCopied : undefined]
              .filter(Boolean)
              .join(' ')}
            onClick={handleCopy}
            disabled={serverInfo === null}
            aria-label={
              serverInfo === null ? t.dj.server.copyButton : t.dj.server.copyAria(serverInfo.url)
            }
            data-testid="dj-qr-copy"
            data-copied={copied ? 'true' : 'false'}
          >
            {copied ? '✓' : t.dj.server.copyButton}
          </button>
        </div>

        <p className={styles.qrInstructions} data-testid="dj-qr-instructions">
          {t.dj.server.instructions}
        </p>
      </div>
    </div>
  );
}

export default QrServerPanel;