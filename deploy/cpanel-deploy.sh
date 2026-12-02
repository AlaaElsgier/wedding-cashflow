#!/usr/bin/env bash
# Runs ON THE SERVER from cPanel "Git Version Control" -> Deploy HEAD Commit.
# The working directory is the cloned `release` branch (built by GitHub after tests pass).
# Database settings come from ~/wct.env, never from the repository.
set -euo pipefail
SRC="$(pwd)"
APP_DIR="${APP_DIR:-$HOME/wct-app}"
NODE_VER="${NODE_VER:-20}"

[ -d "$APP_DIR" ] || { echo "Missing app dir $APP_DIR (create the Node.js app in cPanel first)"; exit 1; }
[ -f "$HOME/wct.env" ] || { echo "Missing ~/wct.env (see DEPLOY.md)"; exit 1; }

# Replace code but keep what cPanel manages in the app root (node_modules link, tmp, logs).
rm -rf "$APP_DIR/src" "$APP_DIR/public" "$APP_DIR/deploy"
cp -a "$SRC/src" "$SRC/public" "$SRC/deploy" "$APP_DIR/"
cp -a "$SRC/package.json" "$SRC/package-lock.json" "$SRC/schema.sql" "$SRC/start.cjs" "$APP_DIR/"
chmod +x "$APP_DIR"/deploy/*.sh 2>/dev/null || true

cd "$APP_DIR"
set -a; . "$HOME/wct.env"; set +a
ACT="$HOME/nodevenv/$(basename "$APP_DIR")/$NODE_VER/bin/activate"
if [ -f "$ACT" ]; then set +u; . "$ACT"; set -u; fi
node --version
npm install --omit=dev --no-audit --no-fund
npm run migrate
mkdir -p tmp && touch tmp/restart.txt   # Passenger restarts the app on the next request
echo "deployed $(date -u +%FT%TZ)"
