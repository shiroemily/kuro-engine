#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

NO_OPEN=0
for arg in "$@"; do
  case "$arg" in
    --no-open) NO_OPEN=1 ;;
  esac
done

PORT_NUM="${PORT:-3828}"
BASE_URL="http://127.0.0.1:${PORT_NUM}"
APP_URL="${BASE_URL}/kuro-engine/"

echo "========================================"
echo "  KuroEngine Launcher"
echo "========================================"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed or not in PATH."
  echo "Please install Node.js 20+ from https://nodejs.org/ and try again."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[ERROR] npm was not found in PATH."
  echo "Please reinstall Node.js from https://nodejs.org/ and try again."
  exit 1
fi

echo "[OK] Node.js $(node -v) detected."

if [ ! -d "node_modules" ]; then
  echo "[INFO] First launch detected - installing dependencies..."
  npm install
  echo "[OK] Dependencies installed."
fi

if [ ! -f "dist/http-server.js" ] || [ -n "$(find src -name '*.ts' -newer dist/http-server.js 2>/dev/null | head -n 1)" ]; then
  echo "[INFO] Building TypeScript backend..."
  npm run build
fi

open_browser() {
  local url="$1"
  for _ in $(seq 1 20); do
    if command -v curl >/dev/null 2>&1 && curl -fsS "${BASE_URL}/api/status" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  if command -v termux-open-url >/dev/null 2>&1; then
    termux-open-url "$url" >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
  fi
}

echo "[INFO] Starting KuroEngine on ${APP_URL} ..."
echo "[INFO] Press Ctrl+C to stop."
echo

if [ "$NO_OPEN" -eq 0 ]; then
  open_browser "$APP_URL" &
  BROWSER_PID=$!
  trap 'kill "$BROWSER_PID" 2>/dev/null || true' EXIT
fi

exec node dist/http-server.js
