#!/usr/bin/env bash
#
# dev-web.sh — launch ONLY the Vite dev server for musica and open it in your
# browser. No Tauri window / WebKitGTK WebView (that path is buggy for now).
#
# The frontend runs fully in the browser: library scanning (File System Access),
# metadata, artwork and audio playback all work. The Tauri-only extras (the
# Subsonic phone server + the SQLite analysis queue) are simply absent — every
# `invoke()` in the app is already wrapped in try/catch, so boot is unaffected.
#
# Chromium-based browsers are recommended (they support the folder picker /
# File System Access API); Firefox falls back to a multi-file picker.
#
# Usage:  bash scripts/dev-web.sh
#
set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

# The project's vite.config pins port 5173 (strictPort). That port is taken by
# an unrelated server on this machine, so start at 5199 and walk up to the first
# free port instead of failing with "port in use".
port_in_use() { ss -ltn "sport = :$1" 2>/dev/null | grep -q LISTEN; }

PORT=5199
while port_in_use "$PORT"; do
  PORT=$((PORT + 1))
  if [ "$PORT" -gt 5299 ]; then
    echo "No free port found in 5199-5299." >&2
    exit 1
  fi
done

URL="http://localhost:${PORT}/"
echo "▶ musica (web) → ${URL}"
echo "  Ctrl-C para detener. Recomendado: Chromium/Chrome (soporta elegir carpeta)."

# Best-effort: open the browser once the server is actually listening.
(
  for _ in $(seq 1 60); do
    if port_in_use "$PORT"; then
      command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL" >/dev/null 2>&1
      break
    fi
    sleep 0.25
  done
) &

# `pnpm exec` runs the local vite binary; args go straight to vite (no pnpm
# arg-forwarding ambiguity). --strictPort so it stays on the port we picked.
exec pnpm exec vite --port "$PORT" --strictPort --host localhost
