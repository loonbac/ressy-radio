/**
 * uploads — client for the user-upload + admin-approval system.
 *
 * Any signed-in user can upload FLAC files (they go to a pending queue); the two
 * configured admins review the queue and approve (→ moved into the library, then
 * indexed + analysed automatically) or reject (deleted).
 */

export interface Me {
  id: string;
  name: string;
  isAdmin: boolean;
}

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

/** Current session user + whether they're an admin, or null if not signed in. */
export async function fetchMe(): Promise<Me | null> {
  try {
    const r = await fetch('/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return null;
    const d = (await r.json()) as { id?: string; name?: string; isAdmin?: boolean };
    if (typeof d.name !== 'string') return null;
    return { id: d.id ?? '', name: d.name, isAdmin: d.isAdmin === true };
  } catch {
    return null;
  }
}

/**
 * Upload FLAC files with progress. Resolves with how many were staged / skipped.
 * Uses XHR so the caller can show an upload progress bar (fetch can't report it).
 */
export function uploadFlacFiles(
  files: File[],
  onProgress?: (fraction: number) => void,
): Promise<{ staged: number; skipped: number }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads', true);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total);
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
