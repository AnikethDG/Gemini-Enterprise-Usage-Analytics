#!/bin/bash
# ==============================================================================
# Launcher: start_dashboard.sh
# Builds (if needed) and serves the Executive Analytics UI on 127.0.0.1:8050.
# ==============================================================================
set -eo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8050}"
HOST="${HOST:-127.0.0.1}"

if [[ ! -d "${SCRIPT_DIR}/frontend/dist" ]]; then
  echo "-> Building React + Vite frontend bundle..."
  (cd "${SCRIPT_DIR}/frontend" && npm install --no-audit --no-fund && npm run build)
fi

echo "-> Starting Gemini Enterprise Executive Usage Analytics UI on http://${HOST}:${PORT}"
exec python3 "${SCRIPT_DIR}/server.py" --host "${HOST}" --port "${PORT}"
