#!/usr/bin/env bash
# Nightly database backup. Keeps 30 days in ~/wct-backups. Settings come from ~/wct.env.
#   cron (cPanel → Cron Jobs):  15 3 * * *  /home/USER/wct-app/deploy/backup.sh >> /home/USER/wct-backups/backup.log 2>&1
set -euo pipefail
ENV_FILE="${WCT_ENV_FILE:-$HOME/wct.env}"
OUT_DIR="${WCT_BACKUP_DIR:-$HOME/wct-backups}"
KEEP_DAYS="${WCT_KEEP_DAYS:-30}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE"; exit 1; }
set -a; . "$ENV_FILE"; set +a
mkdir -p "$OUT_DIR"; chmod 700 "$OUT_DIR"
FILE="$OUT_DIR/wct-$(date +%Y-%m-%d_%H%M%S).sql.gz"
trap 'rm -f "$FILE.part"' ERR EXIT          # never leave a half-written file behind
if [ -n "${DB_PASSWORD:-}" ]; then export MYSQL_PWD="$DB_PASSWORD"; fi   # keeps the password off the command line
mysqldump --host="${DB_HOST:-localhost}" --port="${DB_PORT:-3306}" --user="${DB_USER:?DB_USER missing}" \
  --single-transaction --no-tablespaces --default-character-set=utf8mb4 "${DB_NAME:?DB_NAME missing}" | gzip -9 > "$FILE.part"
gzip -t "$FILE.part"                       # the archive must be readable
[ "$(gzip -dc "$FILE.part" | grep -c 'CREATE TABLE')" -ge 5 ] || { rm -f "$FILE.part"; echo "backup looks incomplete"; exit 1; }
mv "$FILE.part" "$FILE"; chmod 600 "$FILE"
find "$OUT_DIR" -name 'wct-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "ok $(date -u +%FT%TZ) $FILE $(du -h "$FILE" | cut -f1)"
