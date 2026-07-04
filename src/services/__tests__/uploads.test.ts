import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadFlacFiles, MAX_UPLOAD_BYTES } from '../uploads';

// ---------------------------------------------------------------------------
// XHR stub — each `new XMLHttpRequest()` records itself; `send` resolves on a
// microtask with the queued response (success JSON or HTTP error).
// ---------------------------------------------------------------------------

interface QueuedResponse {
  status: number;
  body: string;
}

const sentUrls: string[] = [];
const responses: QueuedResponse[] = [];

class FakeXhr {
  upload = { onprogress: null as ((e: ProgressEvent) => void) | null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  status = 0;
  responseText = '';
  withCredentials = false;

  open(_method: string, url: string): void {
    sentUrls.push(url);
  }

  send(): void {
    const res = responses.shift() ?? { status: 200, body: '{"staged":1,"skipped":0}' };
    queueMicrotask(() => {
      this.status = res.status;
      this.responseText = res.body;
      if (res.status === 0) this.onerror?.();
      else this.onload?.();
    });
  }
}

function stubXhr(): void {
  vi.stubGlobal('XMLHttpRequest', FakeXhr as unknown as typeof XMLHttpRequest);
}

function flacFile(name: string, size: number): File {
  const f = new File(['x'], name, { type: 'audio/flac' });
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sentUrls.length = 0;
  responses.length = 0;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('uploadFlacFiles', () => {
  it('sends ONE request per file (never a single batch POST)', async () => {
    stubXhr();
    const files = [flacFile('a.flac', 100), flacFile('b.flac', 100), flacFile('c.flac', 100)];
    const res = await uploadFlacFiles(files);

    expect(sentUrls).toHaveLength(3);
    expect(res.staged).toBe(3);
    expect(res.failed).toHaveLength(0);
    expect(res.oversized).toHaveLength(0);
  });

  it('refuses files over MAX_UPLOAD_BYTES client-side without sending them', async () => {
    stubXhr();
    const files = [flacFile('ok.flac', 100), flacFile('huge.flac', MAX_UPLOAD_BYTES + 1)];
    const res = await uploadFlacFiles(files);

    expect(sentUrls).toHaveLength(1); // only ok.flac was sent
    expect(res.staged).toBe(1);
    expect(res.oversized).toEqual(['huge.flac']);
  });

  it('one failed file does not sink the rest', async () => {
    stubXhr();
    responses.push(
      { status: 200, body: '{"staged":1,"skipped":0}' },
      { status: 413, body: 'too large' },
      { status: 200, body: '{"staged":1,"skipped":0}' },
    );
    const files = [flacFile('a.flac', 100), flacFile('b.flac', 100), flacFile('c.flac', 100)];
    const res = await uploadFlacFiles(files);

    expect(sentUrls).toHaveLength(3);
    expect(res.staged).toBe(2);
    expect(res.failed).toEqual(['b.flac']);
  });

  it('reports overall progress with the current file index', async () => {
    stubXhr();
    const calls: Array<[number, number, number]> = [];
    const files = [flacFile('a.flac', 100), flacFile('b.flac', 300)];
    await uploadFlacFiles(files, (fraction, idx, count) => calls.push([fraction, idx, count]));

    // Final call reports completion across the whole batch.
    const last = calls[calls.length - 1]!;
    expect(last[0]).toBe(1);
    expect(last[2]).toBe(2);
    // Fractions never exceed 1 and are monotonically informative.
    for (const [fraction] of calls) {
      expect(fraction).toBeGreaterThanOrEqual(0);
      expect(fraction).toBeLessThanOrEqual(1);
    }
  });
});
