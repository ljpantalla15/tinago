#!/bin/sh
# Restore test (BUILD_PLAN.md 13.4): back up, restore into a scratch database with the private key, compare row counts, drop the scratch database.
# Run it on an isolated machine or the test stack, never against production data on a shared machine.
# Needs BACKUP_AGE_RECIPIENT (public key) and BACKUP_AGE_IDENTITY (private key file). Use --log to add a line to docs/BACKUP_RECORD.md.
set -e
if [ -f .env ]; then
  eval $(grep -v '^#' .env | sed 's/\r$//' | sed 's/^[[:space:]]*//' | grep -v '^$' | sed 's/\([^=]*\)=\(.*\)/\1="\2"/')
fi
CONTAINER_CLI="${CONTAINER_CLI:-podman}"
POSTGRES_DB="${POSTGRES_DB:-bhc}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
SCRATCH="bhc_restore_test"
TABLES="households residents resident_medical_conditions users user_zone_assignments zones devices sync_ops visit_rounds household_visits change_log"

q() { "$CONTAINER_CLI" compose exec -T db psql -At -U "$POSTGRES_USER" -d "$1" -c "$2"; }
counts() {
  for t in $TABLES; do printf '%s=%s\n' "$t" "$(q "$1" "SELECT count(*) FROM $t")"; done
}

TEST_DIR=$(mktemp -d)
trap 'rm -rf "$TEST_DIR"; q postgres "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null 2>&1 || true' EXIT

echo "1. Backing up into ${TEST_DIR}..."
BACKUP_DIR="$TEST_DIR" BACKUP_PRUNE=0 sh scripts/backup.sh
FILE=$(ls "$TEST_DIR"/*.sql.age | head -n 1)
if head -c 4000 "$FILE" | grep -aq "PostgreSQL database dump"; then echo "Error: the backup file is NOT encrypted." >&2; exit 1; fi
echo "The file is encrypted (no readable SQL inside)."

echo "2. Restoring into scratch database ${SCRATCH}..."
q postgres "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null
q postgres "CREATE DATABASE $SCRATCH" >/dev/null
RESTORE_DB="$SCRATCH" sh scripts/restore.sh "$FILE" >/dev/null

echo "3. Comparing row counts..."
counts "$POSTGRES_DB" > "$TEST_DIR/live.txt"
counts "$SCRATCH" > "$TEST_DIR/restored.txt"
if diff "$TEST_DIR/live.txt" "$TEST_DIR/restored.txt" >/dev/null; then
  echo "Row counts match:"; cat "$TEST_DIR/restored.txt"
  RESULT="passed"
else
  echo "Row counts DIFFER:"; diff "$TEST_DIR/live.txt" "$TEST_DIR/restored.txt" || true
  RESULT="FAILED"
fi

if [ "$1" = "--log" ]; then
  printf -- '- %s: restore test %s. Row counts compared on %s tables, scratch database dropped.\n' "$(date +%Y-%m-%d)" "$RESULT" "$(echo $TABLES | wc -w | tr -d ' ')" >> docs/BACKUP_RECORD.md
  echo "Logged in docs/BACKUP_RECORD.md."
fi
[ "$RESULT" = "passed" ]
