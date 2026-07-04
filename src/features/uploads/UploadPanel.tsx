import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../../components/common/Icon';
import {
  listMyUploads,
  listPendingUploads,
  reviewUpload,
  uploadFlacFiles,
  MAX_UPLOAD_BYTES,
  type UploadItem,
} from '../../services/uploads';
import { fetchSession, getCachedSession, type SessionUser } from '../../services/session';
import styles from './upload.module.css';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  return `${v.toFixed(v < 10 && u > 0 ? 1 : 0)} ${units[u]}`;
}

function statusLabel(status: string): string {
  if (status === 'pending') return 'Pendiente';
  if (status === 'approved') return 'Aprobada';
  if (status === 'rejected') return 'Rechazada';
  return status;
}

/**
 * UploadWorkspace — the "Subir música" main view. Any user can upload FLAC files
 * (queued for admin review) and track the status of their own uploads (approved
 * / rejected + reason). Admins additionally get the review queue with
 * approve/reject (reject asks for a reason shown to the uploader).
 */
function UploadWorkspace() {
  const [me, setMe] = useState<SessionUser | null>(() => getCachedSession() ?? null);
  const [mine, setMine] = useState<UploadItem[]>([]);
  const [pending, setPending] = useState<UploadItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refreshMine = useCallback(async () => setMine(await listMyUploads()), []);
  const refreshPending = useCallback(async () => setPending(await listPendingUploads()), []);

  useEffect(() => {
    void fetchSession().then(setMe);
    void refreshMine();
  }, [refreshMine]);

  useEffect(() => {
    if (me?.isAdmin) void refreshPending();
  }, [me, refreshPending]);

  const upload = useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList) return;
      const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.flac'));
      if (files.length === 0) {
        setMessage('Solo se aceptan archivos .flac');
        return;
      }
      setUploading(true);
      setProgress(0);
      setMessage('');
      try {
        // One request per file — a single batch POST over ~100 MB dies at
        // Cloudflare's edge without a useful error. Progress shows "i/n".
        const res = await uploadFlacFiles(files, (fraction, fileIndex, fileCount) => {
          setProgress(fraction);
          if (fileCount > 0) setMessage(`Subiendo ${fileIndex}/${fileCount}…`);
        });
        const parts: string[] = [];
        if (res.staged > 0) {
          parts.push(
            `Subido${res.staged === 1 ? '' : 's'} ${res.staged} — pendiente${
              res.staged === 1 ? '' : 's'
            } de aprobación`,
          );
        }
        if (res.skipped > 0) parts.push(`${res.skipped} omitido(s)`);
        if (res.oversized.length > 0) {
          parts.push(
            `demasiado grande(s) para subir por la web (máx. ${Math.floor(
              MAX_UPLOAD_BYTES / (1024 * 1024),
            )} MB): ${res.oversized.join(', ')}`,
          );
        }
        if (res.failed.length > 0) parts.push(`con error (reintenta): ${res.failed.join(', ')}`);
        setMessage(parts.length > 0 ? parts.join(' · ') : 'No se subió ningún archivo.');
        await refreshMine();
        if (me?.isAdmin) await refreshPending();
      } catch {
        setMessage('Error al subir. Intenta de nuevo.');
      } finally {
        setUploading(false);
        setProgress(0);
      }
    },
    [me, refreshMine, refreshPending],
  );

  const review = useCallback(
    async (id: string, approve: boolean) => {
      let reason: string | undefined;
      if (!approve) {
        const r = window.prompt('Motivo del rechazo (se le mostrará al usuario):', '');
        if (r === null) return; // cancelled
        reason = r.trim() || undefined;
      }
      await reviewUpload(id, approve, reason);
      await refreshPending();
    },
    [refreshPending],
  );

  return (
    <div className={styles.workspace} data-testid="upload-workspace">
      <h2 className={styles.title}>Subir música</h2>

      {me ? (
        <div className={styles.whoami} data-testid="upload-whoami">
          Conectado como <strong>{me.name}</strong> · ID <code>{me.id}</code>
          {me.isAdmin ? <span className={styles.adminBadge}>Administrador</span> : null}
        </div>
      ) : null}

      {/* Upload dropzone */}
      <section className={styles.section} data-testid="upload-section">
        <div
          className={[styles.dropzone, dragOver ? `${styles.dropzoneOver} anim-pulse` : ''].filter(Boolean).join(' ')}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void upload(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          data-testid="upload-dropzone"
        >
          <Icon name="folder" size={26} aria-hidden />
          <span>Arrastra tus FLAC aquí o haz clic para elegir</span>
          <input
            ref={inputRef}
            type="file"
            accept=".flac,audio/flac"
            multiple
            hidden
            onChange={(e) => void upload(e.target.files)}
          />
        </div>

        {uploading ? (
          <div className={`${styles.progressWrap} anim-rise-in`} data-testid="upload-progress">
            <div className={styles.progressBar} style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        ) : null}
        {message ? <div className={`${styles.message} anim-rise-in`}>{message}</div> : null}
        <p className={styles.hint}>
          Tus subidas quedan <strong>pendientes</strong> hasta que un administrador las apruebe. Al
          aprobarse aparecen en Álbumes automáticamente. Se guardan tal cual, sin recompresión, para
          mantener la máxima calidad.
        </p>
      </section>

      {/* Tracking of the user's own uploads */}
      <section className={styles.section} data-testid="my-uploads-section">
        <span className={styles.sectionLabel}>Mis subidas</span>
        {mine.length === 0 ? (
          <p className={styles.hint}>Todavía no has subido nada.</p>
        ) : (
          <ul className={styles.list} data-testid="my-uploads">
            {mine.map((u) => (
              <li key={u.id} className={`${styles.trackItem} anim-rise-in`}>
                <div className={styles.row}>
                  <span className={styles.rowName} title={u.filename}>
                    {u.filename}
                  </span>
                  <span className={styles.rowMeta}>{formatBytes(u.size)}</span>
                  <span className={[styles.badge, styles[`badge_${u.status}`] ?? ''].join(' ')}>
                    {statusLabel(u.status)}
                  </span>
                </div>
                {u.status === 'rejected' && u.reason ? (
                  <span className={styles.reason}>Motivo: {u.reason}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Admin review queue */}
      {me?.isAdmin ? (
        <section className={styles.section} data-testid="admin-uploads-section">
          <span className={styles.sectionLabel}>
            Revisión de admins · pendientes ({pending.length})
          </span>
          {pending.length === 0 ? (
            <p className={styles.hint}>No hay subidas pendientes.</p>
          ) : (
            <ul className={styles.list}>
              {pending.map((u) => (
                <li key={u.id} className={styles.reviewRow}>
                  <div className={styles.reviewInfo}>
                    <span className={styles.rowName} title={u.filename}>
                      {u.filename}
                    </span>
                    <span className={styles.rowMeta}>
                      {u.uploaderName} · {formatBytes(u.size)}
                    </span>
                  </div>
                  <div className={styles.reviewActions}>
                    <button
                      type="button"
                      className={styles.approve}
                      onClick={() => void review(u.id, true)}
                      data-testid="upload-approve"
                    >
                      <Icon name="check" size={14} aria-hidden /> Aprobar
                    </button>
                    <button
                      type="button"
                      className={styles.reject}
                      onClick={() => void review(u.id, false)}
                      data-testid="upload-reject"
                    >
                      <Icon name="x" size={14} aria-hidden /> Rechazar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

export default UploadWorkspace;
