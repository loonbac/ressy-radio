/**
 * uploads — client for the user-upload + admin-approval system.
 *
 * Any signed-in user can upload FLAC files (they go to a pending queue); the two
 * configured admins review the queue and approve (→ moved into the library, then
 * indexed + analysed automatically) or reject (deleted).
 */

export interface UploadItem {
  id: string;
  uploaderId: string;
  uploaderName: string;
  filename: string;
  size: number;
  status: 'pending' | 'approved' | 'rejected' | string;
  createdAt: number;
  /** Admin's reason when rejected. */
  reason?: string | null;
}

/**
 * Per-file size cap for web uploads. Cloudflare's proxy (which fronts
 * radio.loonbac-dev.moe) rejects request bodies over 100 MB on the free plan,
 * so anything bigger dies at the edge with no useful error — we refuse it
 * client-side with a clear message instead.
 */
export const MAX_UPLOAD_BYTES = 95 * 1024 * 1024;

export interface UploadResult {
  staged: number;
  skipped: number;
  /** Filenames whose request failed (network / server error). */
  failed: string[];
  /** Filenames refused client-side for exceeding `MAX_UPLOAD_BYTES`. */
  oversized: string[];
}

/** One file → one POST. Resolves with the server's staged/skipped counts. */
function uploadOne(
  file: File,
  onProgress: (loadedBytes: number) => void,
): Promise<{ staged: number; skipped: number }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('files', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads', true);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as { staged?: number; skipped?: number };
          resolve({ staged: data.staged ?? 0, skipped: data.skipped ?? 0 });
        } catch {
          resolve({ staged: 0, skipped: 0 });
        }
      } else {
        reject(new Error(xhr.responseText || `HTTP ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.send(form);
  });
}

/**
 * Upload FLAC files with progress, ONE REQUEST PER FILE (sequential). A single
 * multipart POST with several FLACs easily exceeds Cloudflare's 100 MB
 * per-request cap and the whole batch silently dies at the edge; per-file
 * requests keep each POST small and let one failure not sink the rest.
 * Uses XHR so the caller can show an upload progress bar (fetch can't report it).
 *
 * `onProgress` receives the overall fraction across all files plus the
 * 1-based index of the file currently uploading.
 */
export async function uploadFlacFiles(
  files: File[],
  onProgress?: (fraction: number, fileIndex: number, fileCount: number) => void,
): Promise<UploadResult> {
  const result: UploadResult = { staged: 0, skipped: 0, failed: [], oversized: [] };

  const sendable = files.filter((f) => {
    if (f.size > MAX_UPLOAD_BYTES) {
      result.oversized.push(f.name);
      return false;
    }
    return true;
  });

  const totalBytes = sendable.reduce((sum, f) => sum + f.size, 0);
  let doneBytes = 0;

  for (let i = 0; i < sendable.length; i++) {
    const file = sendable[i]!;
    onProgress?.(totalBytes > 0 ? doneBytes / totalBytes : 0, i + 1, sendable.length);
    try {
      const res = await uploadOne(file, (loaded) => {
        onProgress?.(
          totalBytes > 0 ? (doneBytes + Math.min(loaded, file.size)) / totalBytes : 0,
          i + 1,
          sendable.length,
        );
      });
      result.staged += res.staged;
      result.skipped += res.skipped;
    } catch {
      result.failed.push(file.name);
    }
    doneBytes += file.size;
  }

  onProgress?.(1, sendable.length, sendable.length);
  return result;
}

/** Admin: the pending review queue. */
export async function listPendingUploads(): Promise<UploadItem[]> {
  try {
    const r = await fetch('/api/uploads', { credentials: 'same-origin' });
    if (!r.ok) return [];
    const d = (await r.json()) as { uploads?: UploadItem[] };
    return d.uploads ?? [];
  } catch {
    return [];
  }
}

/** The current user's own uploads (any status). */
export async function listMyUploads(): Promise<UploadItem[]> {
  try {
    const r = await fetch('/api/uploads/mine', { credentials: 'same-origin' });
    if (!r.ok) return [];
    const d = (await r.json()) as { uploads?: UploadItem[] };
    return d.uploads ?? [];
  } catch {
    return [];
  }
}

/** Admin: approve (→ library) or reject (→ deleted, with reason) an upload. */
export async function reviewUpload(
  id: string,
  approve: boolean,
  reason?: string,
): Promise<boolean> {
  try {
    let url = `/api/uploads/${encodeURIComponent(id)}/${approve ? 'approve' : 'reject'}`;
    if (!approve && reason) url += `?reason=${encodeURIComponent(reason)}`;
    const r = await fetch(url, { method: 'POST', credentials: 'same-origin' });
    return r.ok;
  } catch {
    return false;
  }
}
