#!/usr/bin/env bash
# Daily SQLite backup. Add to crontab:
#   0 3 * * *  /home/ubuntu/crous-monitor/deploy/backup-db.sh
set -euo pipefail

DB="${DATABASE_PATH:-/home/ubuntu/crous-monitor/backend/data/crous-monitor.db}"
DEST="${BACKUP_DIR:-/home/ubuntu/crous-monitor-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$DEST"
stamp=$(date +%Y%m%d-%H%M%S)

# .backup is safe to run against a live (WAL) database.
sqlite3 "$DB" ".backup '$DEST/crous-monitor-$stamp.db'"
gzip -f "$DEST/crous-monitor-$stamp.db"

find "$DEST" -name 'crous-monitor-*.db.gz' -mtime "+$KEEP_DAYS" -delete
echo "backup written: $DEST/crous-monitor-$stamp.db.gz"
