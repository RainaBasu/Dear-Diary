#!/usr/bin/env bash
# One-click launcher for A Soft Place to Land (macOS / Linux)
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is needed. Install the LTS version from https://nodejs.org and try again."
  read -r -p "Press Enter to close..." _
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Setting things up the first time (installing packages)..."
  npm install || { read -r -p "Install failed. Press Enter to close..." _; exit 1; }
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example."
fi

PORT_VALUE=$(grep -E '^PORT=' .env | cut -d= -f2)
PORT_VALUE=${PORT_VALUE:-3000}
URL="http://localhost:${PORT_VALUE}"

# Open the browser once the server has had a moment to start
( sleep 2
  if command -v open >/dev/null 2>&1; then open "$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"
  fi ) &

exec node server.js
