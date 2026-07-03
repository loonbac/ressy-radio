#!/usr/bin/env bash
#
# dev-app.sh — launch the full musica desktop app (Tauri + WebKitGTK window).
#
# This compiles/runs the Rust backend (Subsonic server, analysis queue) and
# opens the native WebView window. Use scripts/dev-web.sh instead if you just
# want the UI in a browser.
#
# The project's vite.config pins port 5173 (taken by an unrelated server here),
# so we pick a free port from 5199 up and inject it into BOTH the Vite dev
# command and Tauri's devUrl via a --config override (they must match).
#
# Usage:  bash scripts/dev-app.sh
#
set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

port_in_use() { ss -ltn "sport = :$1" 2>/dev/null | grep -q LISTEN; }

PORT=5199
while port_in_use "$PORT"; do
  PORT=$((PORT + 1))
  if [ "$PORT" -gt 5299 ]; then
    echo "No free port found in 5199-5299." >&2
    exit 1
  fi
done

URL="http://localhost:${PORT}"
echo "▶ musica (app/WebKit) → dev server on ${URL}, opening native window…"
echo "  (Ctrl-C detiene todo. Necesita los plugins de GStreamer para el audio.)"

# Override beforeDevCommand + devUrl so both use the free port we picked.
CONFIG="{\"build\":{\"beforeDevCommand\":\"pnpm dev --port ${PORT} --strictPort\",\"devUrl\":\"${URL}\"}}"

exec pnpm tauri dev --config "$CONFIG" -- --bin musica
