interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemFileHandle | FileSystemDirectoryHandle]>;
}

interface FileSystemFileHandle {
  getFile(): Promise<File>;
}

interface Window {
  showDirectoryPicker?(): Promise<FileSystemDirectoryHandle>;
}

interface HTMLInputElement {
  webkitdirectory?: boolean;
  webkitEntries?: FileSystemEntry[];
}

interface FileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file(success: (file: File) => void, error?: (err: Error) => void): void;
}

// PR-6: `DedicatedWorkerGlobalScope` is shipped in `lib.webworker.d.ts`, not
// `lib.dom.d.ts`. Adding `WebWorker` to the project's `lib` array triggers
// a wave of conflicts (every DOM surface needs guards), so we declare the
// narrow subset PR-6 actually touches here. Analysis worker code uses
// `instanceof DedicatedWorkerGlobalScope` to decide whether to register the
// message loop — `lib.webworker`'s full surface is not needed.
interface DedicatedWorkerGlobalScope {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
}
declare var DedicatedWorkerGlobalScope: {
  prototype: DedicatedWorkerGlobalScope;
  new (): DedicatedWorkerGlobalScope;
};
