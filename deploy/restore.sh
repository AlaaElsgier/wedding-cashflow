#!/usr/bin/env bash
# Restore a backup INTO THE DATABASE NAMED IN ~/wct.env. This replaces everything in it.
#   ./restore.sh ~/wct-backups/wct-2026-12-02_031500.sql.gz
set -euo pipefail
FILE="${1:?usage: restore.sh <backup.sql.gz>}"
ENV_FILE="${WCT_ENV_FILE:-$HOME/wct.env}"
set -a; . "$ENV_FILE"; set +a
gzip -t "$FILE"
echo "This will REPLACE all data in database '${DB_NAME}' with $FILE"
read -r -p "Type the database name to continue: " ans
[ "$ans" = "$DB_NAME" ] || { echo "cancelled"; exit 1; }
if [ -n "${DB_PASSWORD:-}" ]; then export MYSQL_PWD="$DB_PASSWORD"; fi
gzip -dc "$FILE" | mysql --host="${DB_HOST:-localhost}" --port="${DB_PORT:-3306}" --user="$DB_USER" --default-character-set=utf8mb4 "$DB_NAME"
echo "restored"
