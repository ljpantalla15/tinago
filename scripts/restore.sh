#!/bin/sh
# Restore a backup (BUILD_PLAN.md 13.4). Encrypted backups (.sql.age) need the PRIVATE key: BACKUP_AGE_IDENTITY=/path/to/backup-key.txt
# Usage: restore.sh [backup-file]      RESTORE_DB=name restores into another database (for the quarterly restore test).
# Old plain .sql backups still restore, with a warning.
set -e
(set -o pipefail) 2>/dev/null && set -o pipefail

export PATH="$PATH:/c/Program Files/PostgreSQL/18/bin:/c/Program Files/PostgreSQL/17/bin:/c/Program Files/PostgreSQL/16/bin:/usr/local/bin:/usr/bin"

BACKUP_FILE="$1"
BACKUP_DIR="${BACKUP_DIR:-backups}"

if [ -z "$BACKUP_FILE" ]; then
  BACKUP_FILE=$(ls -t "$BACKUP_DIR"/*.sql.age 2>/dev/null | head -n 1)
  if [ -z "$BACKUP_FILE" ]; then
    echo "Usage: $0 <path-to-backup.sql.age>" >&2
    echo "Error: No backup file specified and no encrypted backup found in ${BACKUP_DIR}/." >&2
    exit 1
  fi
  echo "No backup file specified. Using most recent: ${BACKUP_FILE}"
fi

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Error: Backup file '${BACKUP_FILE}' not found." >&2
  exit 1
fi

if [ -f .env ]; then
  eval $(grep -v '^#' .env | sed 's/\r$//' | sed 's/^[[:space:]]*//' | grep -v '^$' | sed 's/\([^=]*\)=\(.*\)/\1="\2"/')
fi

CONTAINER_CLI="${CONTAINER_CLI:-podman}"
TARGET_DB="${RESTORE_DB:-${POSTGRES_DB:-bhc}}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
POSTGRES_HOST="${POSTGRES_HOST:-localhost}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"

case "$BACKUP_FILE" in
  *.age)
    command -v age >/dev/null 2>&1 || { echo "Error: 'age' is not installed." >&2; exit 1; }
    if [ -z "$BACKUP_AGE_IDENTITY" ] || [ ! -f "$BACKUP_AGE_IDENTITY" ]; then
      echo "Error: set BACKUP_AGE_IDENTITY to the private key file (backup-key.txt). Only its holder can restore." >&2
      exit 1
    fi
    readdump() { age -d -i "$BACKUP_AGE_IDENTITY" "$BACKUP_FILE"; } ;;
  *)
    echo "Warning: ${BACKUP_FILE} is a plain, unencrypted backup." >&2
    readdump() { cat "$BACKUP_FILE"; } ;;
esac

echo "Restoring ${BACKUP_FILE} into database '${TARGET_DB}'..."

# Pick how to reach PostgreSQL once, then run psql the same way for the dump, the grants, and the migrations.
if command -v "$CONTAINER_CLI" >/dev/null 2>&1 && "$CONTAINER_CLI" compose ps --status running db 2>/dev/null | grep -q db; then
  echo "Restoring via podman compose 'db' container..."
  runsql() { "$CONTAINER_CLI" compose exec -T db psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$TARGET_DB"; }
elif command -v psql >/dev/null 2>&1; then
  echo "Restoring via PostgreSQL psql (${POSTGRES_HOST}:${POSTGRES_PORT})..."
  runsql() { PGPASSWORD="${POSTGRES_PASSWORD}" psql -v ON_ERROR_STOP=1 -q -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$TARGET_DB"; }
else
  echo "Error: Neither $CONTAINER_CLI nor psql was found in PATH." >&2
  exit 1
fi

readdump | runsql
echo "Re-applying bhc_api grants (backups use --no-privileges)..."
runsql < database/02_api_role.sql
# The migrations add tables and grants after the first schema. Each one is safe to run twice, so run them all again.
for m in database/migrations/*.sql; do
  [ -e "$m" ] || continue
  echo "Re-applying $m..."
  runsql < "$m"
done

echo "Restore completed successfully into '${TARGET_DB}'."
