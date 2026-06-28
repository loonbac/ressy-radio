// Subsonic server runtime info surfaced to the frontend.
//
// PR-2 uses this only for console logging on startup; PR-5 will display
// the URL + QR code in `QrServerPanel.tsx`.

export interface SubsonicServerInfo {
  /** Port the server actually bound to (after fallback). */
  port: number;
  /** Convenience URL string built by the Rust side. */
  url: string;
}