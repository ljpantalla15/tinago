#!/bin/sh
# Encrypted database backup (BUILD_PLAN.md 13.4). pg_dump goes straight into `age` with a PUBLIC key, so no plain copy ever touches the disk.
# Only the holder of the private key can restore. Keep the private key off this server.
#
# Needs in .env (or the environment):  BACKUP_AGE_RECIPIENT=age1...   (the public key, safe to store)
# Neon (production):                   BACKUP_TARGET=neon  and  BACKUP_DATABASE_URL=...  (the owner role; falls back to MIGRATE_DATABASE_URL, then DATABASE_URL).
#                                      The pooler part of the host is removed: pg_dump needs the direct connection. The URL is never printed.
#                                      pg_dump must be as new as the server (Neon runs 18). If the host has an older one, a postgres:18 container is used (BACKUP_PG_IMAGE).
# Optional:                            BACKUP_OFFSITE_DIR=/path/to/external/drive   (a copy is placed there too)
#                                      BACKUP_DIR=backups   BACKUP_PRUNE=0 to keep everything
set -e
# A failed pg_dump must fail the whole pipe, or a half dump would be encrypted and look fine.
(set -o pipefail) 2>/dev/null && set -o pipefail

export PATH="$PATH:/c/Program Files/PostgreSQL/18/bin:/c/Program Files/PostgreSQL/17/bin:/c/Program Files/PostgreSQL/16/bin:/usr/local/bin:/usr/bin"

if [ -f .env ]; then
  eval $(grep -v '^#' .env | sed 's/\r$//' | sed 's/^[[:space:]]*//' | grep -v '^$' | sed 's/\([^=]*\)=\(.*\)/\1="\2"/')
fi

CONTAINER_CLI="${CONTAINER_CLI:-podman}"
POSTGRES_DB="${POSTGRES_DB:-bhc}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
POSTGRES_HOST="${POSTGRES_HOST:-localhost}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"
BACKUP_DIR="${BACKUP_DIR:-backups}"

if ! command -v age >/dev/null 2>&1; then
  echo "Error: 'age' is not installed. Install it first (https://github.com/FiloSottile/age)." >&2
  exit 1
fi
case "$BACKUP_AGE_RECIPIENT" in
  age1*) ;;
  *) echo "Error: set BACKUP_AGE_RECIPIENT to the public key (starts with age1). Make a key pair with: age-keygen -o backup-key.txt" >&2
     echo "Keep backup-key.txt (the private key) OFF this server. Put only the public key in .env." >&2
     exit 1 ;;
esac

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/bhc_backup_${TIMESTAMP}.sql.age"
TMP_FILE="${BACKUP_FILE}.partial"
mkdir -p "$BACKUP_DIR"
trap 'rm -f "$TMP_FILE"' EXIT

echo "Creating encrypted database backup at ${BACKUP_FILE}..."

# One line per run in backups/backup.log: when, what happened, how big. Never a password or a URL.
log_line() { printf '%s %s\n' "$(date +'%Y-%m-%d %H:%M:%S')" "$1" >> "${BACKUP_DIR}/backup.log" 2>/dev/null || true; }

pg_major() { "$1" --version 2>/dev/null | sed -n 's/[^0-9]*\([0-9][0-9]*\).*/\1/p' | head -n 1; }

dump_neon() {
  SRC_URL="${BACKUP_DATABASE_URL:-${MIGRATE_DATABASE_URL:-$DATABASE_URL}}"
  if [ -z "$SRC_URL" ]; then echo "Error: set BACKUP_DATABASE_URL (or DATABASE_URL) for BACKUP_TARGET=neon." >&2; return 1; fi
  PGDUMP_URL=$(printf '%s' "$SRC_URL" | sed 's/-pooler//')
  # libpq checks the server certificate only when it has a root to check against. Use the system roots unless the URL names one.
  case "$PGDUMP_URL" in
    *sslrootcert=*) ;;
    *sslmode=verify-full*|*sslmode=verify-ca*) PGDUMP_URL="${PGDUMP_URL}&sslrootcert=system" ;;
  esac
  export PGDUMP_URL
  WANT="${BACKUP_PG_MAJOR:-18}"
  if command -v pg_dump >/dev/null 2>&1 && [ "$(pg_major pg_dump)" -ge "$WANT" ] 2>/dev/null; then
    echo "Backing up from Neon with the host pg_dump..." >&2
    pg_dump "$PGDUMP_URL" --clean --if-exists --no-owner --no-privileges
  elif command -v "$CONTAINER_CLI" >/dev/null 2>&1; then
    echo "Backing up from Neon with pg_dump ${WANT} in a container..." >&2
    # -e NAME with no value passes the variable without putting the URL on the command line
    "$CONTAINER_CLI" run --rm -e PGDUMP_URL "${BACKUP_PG_IMAGE:-docker.io/library/postgres:${WANT}-alpine}" \
      sh -c 'pg_dump "$PGDUMP_URL" --clean --if-exists --no-owner --no-privileges'
  else
    echo "Error: pg_dump ${WANT} or newer is needed for Neon, and neither it nor $CONTAINER_CLI was found." >&2
    return 1
  fi
}

dump() {
  if [ "${BACKUP_TARGET:-local}" = "neon" ]; then
    dump_neon
  elif command -v "$CONTAINER_CLI" >/dev/null 2>&1 && "$CONTAINER_CLI" compose ps --status running db 2>/dev/null | grep -q db; then
    echo "Backing up from podman compose 'db' container..." >&2
    "$CONTAINER_CLI" compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges
  elif command -v pg_dump >/dev/null 2>&1; then
    echo "Backing up from PostgreSQL instance (${POSTGRES_HOST}:${POSTGRES_PORT})..." >&2
    PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges
  else
    echo "Error: Neither $CONTAINER_CLI nor pg_dump was found in PATH." >&2
    return 1
  fi
}

if ! dump | age -r "$BACKUP_AGE_RECIPIENT" -o "$TMP_FILE"; then
  echo "Error: the backup failed." >&2
  log_line "FAILED target=${BACKUP_TARGET:-local}"
  exit 1
fi
if [ ! -s "$TMP_FILE" ]; then
  echo "Error: Backup file is empty." >&2
  log_line "FAILED target=${BACKUP_TARGET:-local} empty file"
  exit 1
fi
mv "$TMP_FILE" "$BACKUP_FILE"
SIZE=$(wc -c < "$BACKUP_FILE" | tr -d ' ')
echo "Backup completed successfully: ${BACKUP_FILE} (${SIZE} bytes, encrypted)"
log_line "OK target=${BACKUP_TARGET:-local} file=$(basename "$BACKUP_FILE") bytes=${SIZE}"

if [ -n "$BACKUP_OFFSITE_DIR" ]; then
  if [ -d "$BACKUP_OFFSITE_DIR" ]; then
    cp -- "$BACKUP_FILE" "$BACKUP_OFFSITE_DIR/" && echo "Copied to ${BACKUP_OFFSITE_DIR}."
  else
    echo "Warning: BACKUP_OFFSITE_DIR '${BACKUP_OFFSITE_DIR}' is not there. Plug in the external drive and copy ${BACKUP_FILE} by hand." >&2
  fi
else
  echo "Reminder: keep one copy off the server (external drive kept by the Admin)."
fi

if [ "${BACKUP_PRUNE:-1}" = "1" ]; then
  sh "$(dirname "$0")/backup-prune.sh" "$BACKUP_DIR"
fi
