# musica

Local FLAC player with a Subsonic REST server and Auto-DJ. Built as a Tauri 2
desktop shell that hosts the Vite SPA unchanged and runs the Rust runtime
owning the Subsonic TCP server.

## Requirements

- Node.js >= 20
- pnpm >= 9 (npm is **not** supported — supply-chain hardening)
- Rust toolchain (stable, 1.70+)
- Linux: `webkit2gtk-4.1` (Tauri WebView backend)

## Install

```bash
pnpm install
```

This generates `pnpm-lock.yaml` from `package.json`. Do **not** use `npm` or
`yarn` — the lockfiles will diverge and the security hardening in `.npmrc`/
`.pnpmrc` will be bypassed.

## Scripts

| Command | What it does |
|---------|--------------|
| `pnpm dev` | Vite dev server on `http://localhost:5173` (SPA in browser) |
| `pnpm tauri dev` | Launches the Tauri shell, which spawns Vite and loads the SPA inside the WebView at `http://localhost:5173` |
| `pnpm build` | Production SPA build to `dist/` |
| `pnpm tauri build` | Produces a native desktop binary (and platform bundle on Mac/Windows) |
| `pnpm test` | Vitest run (422 tests, includes the LOON CRT feature suite) |
| `pnpm typecheck` | `tsc --noEmit` |

## Tauri Desktop

The Rust workspace lives in `src-tauri/`. The shell uses the WebView to load
the Vite SPA:

- **Dev**: Tauri spawns `pnpm dev`, waits for `http://localhost:5173`, and
  points the WebView there. The shell exposes a Tauri IPC bridge for later
  PRs (Subsonic server, Auto-DJ commands).
- **Build**: Tauri runs `pnpm build` to populate `dist/`, then bundles the
  production binary that loads the bundled `dist/index.html` via the custom
  `tauri://` protocol.

### Subsonic server (coming in PR-2+)

The Rust runtime will bind a TCP port (default `4533`) for the Subsonic REST
1.16.1 API. Fallback ports `4534`–`4538` are tried if the default is busy.
This is not in PR-1 — only the empty shell is shipped here.

## Project layout

```
src/                  Vite SPA (React 19 + Zustand)
src-tauri/            Rust shell (Tauri 2)
  src/main.rs         Binary entrypoint
  src/lib.rs          musica_lib::run() — Tauri Builder
  tauri.conf.json     Shell config (windows, bundle, dev URL)
  Cargo.toml          Rust deps
  icons/              Placeholder icons (replace before release)
openspec/             SDD artifacts for the subsonic-dj-server change
```

## Security

`.npmrc` enforces `engine-strict=true`, `audit-level=high`, and disallows
loose peer-dep resolution. The pnpm `resolution-strategy=highest` ensures
security patches bubble up automatically within semver ranges.
