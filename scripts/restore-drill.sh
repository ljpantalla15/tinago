#!/bin/sh
# Quarterly restore drill (BUILD_PLAN.md 11.10): decrypt a backup, restore it into the local Podman database, run the migrations, run the API checks, wipe it.
#
# Usage: sh scripts/restore-drill.sh [backup-file] [--strict] [--keep] [--log]
#   backup-file  an encrypted .sql.age file. Default: the newest one in backups/ (or BACKUP_DIR).
#   --strict     fail if scripts/migrate.js applies anything (use it when no migration was added since the backup)
#   --keep       keep the scratch database at the end (it holds the restored data)
#   --log        add a line to docs/BACKUP_RECORD.md
#
# Needs: age and the PRIVATE key (BACKUP_AGE_IDENTITY=/path/to/backup-key.txt), Podman with the db service running and its port
# published on 127.0.0.1 (compose.test.yaml), node, and .env with POSTGRES_USER, POSTGRES_PASSWORD, BHC_API_PASSWORD.
# Run it on an isolated machine. A production backup holds real resident data: the scratch database is dropped when the drill ends.
# Checks that need the demo accounts (the full API test suite) run only when the restored copy has them. A production copy gets the smoke check.
set -e
(set -o pipefail) 2>/dev/null && set -o pipefail

STRICT=0; KEEP=0; LOG=0; FILE=""
for a in "$@"; do
  case "$a" in
    --strict) STRICT=1 ;;
    --keep) KEEP=1 ;;
    --log) LOG=1 ;;
    -*) echo "Unknown option $a" >&2; exit 2 ;;
    *) FILE="$a" ;;
  esac
done

if [ -f .env ]; then
  eval $(grep -v '^#' .env | sed 's/\r$//' | sed 's/^[[:space:]]*//' | grep -v '^$' | sed 's/\([^=]*\)=\(.*\)/\1="\2"/')
fi
CONTAINER_CLI="${CONTAINER_CLI:-podman}"
POSTGRES_DB="${POSTGRES_DB:-bhc}"
PG_HOST="${PG_HOST:-127.0.0.1}"
PG_PORT="${PG_PORT:-5432}"
SCRATCH="${DRILL_DB:-bhc_drill}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RESULT="PASSED"
NOTES=""

fail() { echo "FAILED: $1" >&2; RESULT="FAILED"; NOTES="$1"; exit 1; }
q() { "$CONTAINER_CLI" compose exec -T db psql -At -U "$POSTGRES_USER" -d "$1" -c "$2" 2>/dev/null; }
cleanup() {
  code=$?
  if [ "$KEEP" -eq 0 ]; then q postgres "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null 2>&1 || true; echo "Scratch database ${SCRATCH} dropped."; fi
  [ "$code" -ne 0 ] && RESULT="FAILED"
  if [ "$LOG" -eq 1 ]; then
    printf -- '- %s: restore drill %s. %s\n' "$(date +%Y-%m-%d)" "$RESULT" "${NOTES:-Decrypted, restored, migrated, API checks run. Scratch database dropped.}" >> docs/BACKUP_RECORD.md
    echo "Logged in docs/BACKUP_RECORD.md."
  fi
  if [ "$code" -eq 0 ]; then echo "Restore drill PASSED."; else echo "Restore drill FAILED." >&2; fi
}
trap cleanup EXIT

[ -n "$POSTGRES_USER" ] && [ -n "$POSTGRES_PASSWORD" ] || fail "POSTGRES_USER and POSTGRES_PASSWORD are needed in .env"
[ -n "$BHC_API_PASSWORD" ] || fail "BHC_API_PASSWORD is needed in .env (the drill logs in as bhc_api)"
command -v age >/dev/null 2>&1 || fail "age is not installed"
[ -n "$BACKUP_AGE_IDENTITY" ] && [ -f "$BACKUP_AGE_IDENTITY" ] || fail "set BACKUP_AGE_IDENTITY to the private key file"
if [ -z "$FILE" ]; then FILE=$(ls -t "$BACKUP_DIR"/*.sql.age 2>/dev/null | head -n 1); fi
[ -n "$FILE" ] && [ -f "$FILE" ] || fail "no encrypted backup found (give a file, or put .sql.age files in ${BACKUP_DIR}/)"
q postgres "SELECT 1" >/dev/null || fail "the Podman db service is not running (podman compose up -d db)"

echo "Drill on: ${FILE}"
echo "1. Decrypt: checking the private key opens the file..."
# head closes the pipe early, so age is allowed to end with a broken-pipe status here
{ age -d -i "$BACKUP_AGE_IDENTITY" "$FILE" 2>/dev/null || true; } | head -c 600 | grep -aq "PostgreSQL database dump" || fail "the key did not open the backup, or it is not a pg_dump"
echo "   ok"

echo "2. Restore into scratch database ${SCRATCH}..."
q postgres "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null
q postgres "CREATE DATABASE $SCRATCH" >/dev/null
RESTORE_DB="$SCRATCH" sh scripts/restore.sh "$FILE" > "${TMPDIR:-/tmp}/bhc-drill-restore.log" 2>&1 || { tail -5 "${TMPDIR:-/tmp}/bhc-drill-restore.log" >&2; fail "the restore failed"; }
echo "   ok ($(q "$SCRATCH" "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'") tables)"

echo "3. Migrate: scripts/migrate.js on the restored copy..."
OUT=$(MIGRATE_DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${PG_HOST}:${PG_PORT}/${SCRATCH}" node scripts/migrate.js 2>&1) || { echo "$OUT" | tail -3 >&2; fail "migrate failed on the restored copy"; }
case "$OUT" in
  *"Nothing to apply"*) echo "   ok: nothing to apply" ;;
  *) echo "$OUT" | grep -E "^Applying|^Applied" | sed 's/^/   /'
     if [ "$STRICT" -eq 1 ]; then fail "migrate applied files to the restored copy (--strict)"; fi
     echo "   note: the backup was older than the newest migrations, so they were applied (use --strict to treat this as a failure)." ;;
esac

echo "4. API checks against the restored copy..."
export DATABASE_URL="postgres://bhc_api:${BHC_API_PASSWORD}@${PG_HOST}:${PG_PORT}/${SCRATCH}"
DEMO=$(q "$SCRATCH" "SELECT count(*) FROM users WHERE username IN ('admin1','bhw1','bhw2','midwife1')")
if [ "${DEMO:-0}" -gt 0 ]; then
  echo "   the copy has demo accounts (a test-stack backup): running the full API test suite"
  ( cd api && BHC_ENV=test npm test 2>&1 | grep -E "^# (tests|pass|fail)|^not ok" ) > "${TMPDIR:-/tmp}/bhc-drill-api.log" || true
  cat "${TMPDIR:-/tmp}/bhc-drill-api.log" | sed 's/^/   /'
  grep -q "^# fail 0" "${TMPDIR:-/tmp}/bhc-drill-api.log" || fail "the API test suite had failures on the restored copy"
else
  echo "   the copy has no demo accounts (a production backup): running the smoke check instead of the demo-data tests"
  if SMOKE=$(cd api && BHC_ENV=production NODE_ENV=production JWT_SECRET="drill-$(date +%s)-not-a-real-secret-value-0000" node scripts/drill-smoke.js 2>&1); then
    echo "$SMOKE" | sed 's/^/   /'
  else
    echo "$SMOKE" | sed 's/^/   /' >&2
    fail "the API smoke check failed on the restored copy"
  fi
fi
echo "All steps passed."
