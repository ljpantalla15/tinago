#!/bin/sh
# Installs the nightly backup as a systemd USER timer (BUILD_PLAN.md 11.9). No root needed.
# Usage: sh scripts/schedule/install-systemd.sh [--uninstall]     Run it from the repository, on the Admin's PC or the server.
# Before you install: put BACKUP_TARGET=neon, BACKUP_AGE_RECIPIENT=age1... and (optional) BACKUP_OFFSITE_DIR in .env.
# To run while you are logged out: loginctl enable-linger "$USER"
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

if [ "$1" = "--uninstall" ]; then
  systemctl --user disable --now bhc-backup.timer 2>/dev/null || true
  rm -f "$UNITS/bhc-backup.service" "$UNITS/bhc-backup.timer"
  systemctl --user daemon-reload
  echo "Removed the nightly backup timer."
  exit 0
fi

command -v systemctl >/dev/null 2>&1 || { echo "Error: systemd was not found. On Windows use scripts/schedule/install-task.ps1." >&2; exit 1; }
grep -q '^BACKUP_AGE_RECIPIENT=age1' "$REPO/.env" 2>/dev/null || echo "Warning: BACKUP_AGE_RECIPIENT is not set in $REPO/.env yet. The backup will refuse to run until it is." >&2

mkdir -p "$UNITS"
for unit in bhc-backup.service bhc-backup.timer; do
  sed "s#@REPO@#$REPO#g" "$HERE/$unit.in" > "$UNITS/$unit"
done
systemctl --user daemon-reload
systemctl --user enable --now bhc-backup.timer
echo "Installed. The backup runs every night at about 02:00."
systemctl --user list-timers bhc-backup.timer --no-pager || true
echo "Test it now with: systemctl --user start bhc-backup.service   then read it with: journalctl --user -u bhc-backup.service -n 20"
