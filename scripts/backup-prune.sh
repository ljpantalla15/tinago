#!/bin/sh
# Keeps 14 daily and 12 monthly encrypted backups (BUILD_PLAN.md 13.4) and removes the rest.
#   daily:   the 14 newest backups
#   monthly: the newest backup of each of the 12 most recent months
# Usage: backup-prune.sh [--dry-run] [backup-dir]   Only files named bhc_backup_YYYYMMDD_HHMMSS.sql.age are looked at.
set -e
DRY=0
if [ "$1" = "--dry-run" ]; then DRY=1; shift; fi
DIR="${1:-backups}"
DAILY="${BACKUP_KEEP_DAILY:-14}"
MONTHLY="${BACKUP_KEEP_MONTHLY:-12}"

LIST=$(ls -1 "$DIR" 2>/dev/null | grep -E '^bhc_backup_[0-9]{8}_[0-9]{6}\.sql\.age$' | sort -r || true)
[ -n "$LIST" ] || { echo "No encrypted backups in $DIR."; exit 0; }

KEEP=$( { printf '%s\n' "$LIST" | head -n "$DAILY"
          printf '%s\n' "$LIST" | awk '{ m = substr($0, 12, 6); if (!(m in seen)) { seen[m] = 1; print } }' | head -n "$MONTHLY"
        } | sort -u )

REMOVED=0
for f in $LIST; do
  if ! printf '%s\n' "$KEEP" | grep -qx "$f"; then
    if [ "$DRY" -eq 1 ]; then echo "Would remove $f"; else rm -f -- "$DIR/$f"; echo "Removed $f"; fi
    REMOVED=$((REMOVED + 1))
  fi
done
echo "Kept $(printf '%s\n' "$KEEP" | grep -c .) backups, removed $REMOVED."
