# tauri-shell Specification

## Purpose

Tauri 2 desktop wrapper that hosts the existing Vite SPA unchanged and runs the
native Rust runtime owning the Subsonic TCP server. Covers build, lifecycle,
port binding, and shutdown — not the Subsonic protocol (see `subsonic-server`).

## Requirements

### Requirement: Cross-Platform Binary Build

The system MUST produce a runnable desktop binary for Linux, macOS, and Windows
via the Tauri 2 CLI. Each binary SHALL embed the production SPA assets.

#### Scenario: CI builds all three targets
- GIVEN the Tauri toolchain is installed
- WHEN `tauri build` runs on each platform
- THEN a native executable is produced that launches the WebView without external deps

#### Scenario: Missing platform toolchain
- GIVEN Rust or the OS webview SDK is absent
- WHEN the build runs
- THEN it fails with a clear toolchain error before producing artifacts

### Requirement: SPA Runs Unchanged Inside WebView

The system MUST load the existing Vite SPA inside the Tauri WebView with zero
edits to SPA source. No SPA code SHALL depend on a Tauri global at boot.

#### Scenario: Production asset load
- GIVEN a production build
- WHEN the WebView launches
- THEN it loads the bundled `index.html` via `tauri://` / `file://`
- AND renders identically to the browser build

#### Scenario: SPA references undefined Tauri API
- GIVEN the SPA calls a Tauri-only API at import time
- WHEN the SPA runs in a plain browser
- THEN the call MUST be guarded so the browser path still works

### Requirement: Subsonic TCP Port Binding

The Rust main process SHALL open a configurable TCP port (default 4533) for the
Subsonic HTTP server. The chosen port MUST be advertised to the SPA.

#### Scenario: Default port free
- GIVEN no process holds 4533
- WHEN the app starts
- THEN the Rust server binds 4533
- AND the SPA receives the resolved port

#### Scenario: Default port in use, fallback succeeds
- GIVEN another process holds 4533
- WHEN the app starts
- THEN the server retries 4534, 4535, ... up to 5 attempts
- AND binds the first free port or exits with an error if none is free

### Requirement: Development Mode Routing

In development the system MUST keep the Vite dev server on 5173 while the
Subsonic server listens on 4533. The WebView SHALL point at `http://localhost:5173`.

#### Scenario: `tauri dev` boot
- GIVEN `tauri dev` is invoked
- WHEN Vite is ready on 5173
- THEN the WebView loads `http://localhost:5173` and the server is reachable on 4533

#### Scenario: Vite not ready
- GIVEN Vite has not finished booting
- WHEN Tauri opens the WebView
- THEN the shell SHOULD retry loading until Vite responds or a timeout elapses

### Requirement: Single-Instance Lock

The system MUST enforce that only one musica instance binds the Subsonic server.
A second launch SHALL focus the existing window and MUST NOT start a second server.

#### Scenario: Second launch on same machine
- GIVEN a musica instance is already serving on 4533
- WHEN a second instance starts
- THEN it detects the lock and focuses the existing window instead of binding a port

#### Scenario: Stale lock after crash
- GIVEN the previous instance crashed without releasing the lock
- WHEN a new instance starts
- THEN it MAY reclaim the lock after verifying the port is free

### Requirement: Graceful Shutdown

On window close the system MUST stop the Subsonic server within 2 seconds and
flush the in-flight scrobble buffer.

#### Scenario: Normal close
- GIVEN the server is serving a request
- WHEN the user closes the window
- THEN pending writes complete and the port is released within 2s

#### Scenario: Forced quit during stream
- GIVEN a `stream` response is mid-transfer
- WHEN the process receives SIGTERM
- THEN the connection is dropped and the port released without hanging the OS
