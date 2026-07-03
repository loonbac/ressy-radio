import '@testing-library/jest-dom';

// jsdom does not implement URL.revokeObjectURL or URL.createObjectURL.
// Provide no-op stubs so ObjectUrlRegistry tests pass.
if (typeof URL.revokeObjectURL === 'undefined') {
  const createdUrls = new Map<string, string>();
  URL.revokeObjectURL = vi.fn();
  URL.createObjectURL = vi.fn((obj: Blob | MediaSource) => {
    const url = `blob:mock/${Math.random().toString(36).slice(2)}`;
    createdUrls.set(url, 'registered');
    return url;
  });
}

// jsdom (this version) does not implement Blob.prototype.arrayBuffer. The
// AudioEngine reads the file into memory before creating the object URL, so
// provide a faithful FileReader-based shim. Only installed when the real method
// is missing — production (WebKitGTK) has it natively.
if (
  typeof Blob !== 'undefined' &&
  typeof Blob.prototype.arrayBuffer !== 'function'
) {
  Blob.prototype.arrayBuffer = function arrayBuffer(): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
}

// jsdom does not implement window.matchMedia. CapabilityService calls it to
// detect prefers-reduced-motion; provide a stub that returns matches=false.
if (typeof window !== 'undefined' && typeof window.matchMedia === 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

// jsdom only exposes `localStorage` when the window has a real (non-opaque)
// origin AND when the storage object is constructed. Recent jsdom versions
// leave `window.localStorage` undefined unless the URL has been resolved to
// a real origin. The vitest environmentOptions above set the URL, but the
// storage object is only lazily constructed; provide an in-memory shim so
// the i18n layer (which persists the chosen locale) can use it without
// per-test stubs. The shim only runs when the real `localStorage` is
// missing — production code (jsdom included) wins when it's present.
if (typeof window !== 'undefined' && typeof window.localStorage === 'undefined') {
  const memory = new Map<string, string>();
  const shim: Storage = {
    get length() {
      return memory.size;
    },
    clear() {
      memory.clear();
    },
    getItem(key) {
      return memory.has(key) ? (memory.get(key) as string) : null;
    },
    key(index) {
      return Array.from(memory.keys())[index] ?? null;
    },
    removeItem(key) {
      memory.delete(key);
    },
    setItem(key, value) {
      memory.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: shim,
  });
}