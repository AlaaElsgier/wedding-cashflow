#!/usr/bin/env bash
# Runs ON THE SERVER after the files are copied (called by the GitHub workflow).
# Reads database settings from ~/wct.env (never from the repository).
set -euo pipefail
APP_DIR="${1:?usage: server-update.sh <app dir> [node activate command]}"
ACTIVATE="${2:-}"
cd "$APP_DIR"
[ -f "$HOME/wct.env" ] || { echo "Missing ~/wct.env (see DEPLOY.md step 3)"; exit 1; }
set -a; . "$HOME/wct.env"; set +a
if [ -n "$ACTIVATE" ]; then eval "$ACTIVATE"; fi
node --version
npm install --omit=dev --no-audit --no-fund
npm run migrate
chmod +x deploy/*.sh 2>/dev/null || true
mkdir -p tmp && touch tmp/restart.txt   # Passenger restarts the app on the next request
echo "deployed $(date -u +%FT%TZ)"
