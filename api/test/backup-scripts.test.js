import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Backup scripts (BUILD_PLAN.md 13.4): retention of 14 daily and 12 monthly copies, and refusal to make a plain backup.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sh = (script, args, env = {}) => spawnSync('sh', [path.join(root, 'scripts', script), ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmpdir(), ...env } });
const name = (d, t = '020000') => `bhc_backup_${d}_${t}.sql.age`;
const make = (dir, names) => names.forEach((n) => writeFileSync(path.join(dir, n), 'x'));
const left = (dir) => readdirSync(dir).sort();

// A calendar: every day of 2026 up to 30 November, one backup a day
const days = [];
for (let d = new Date(Date.UTC(2026, 0, 1)); d <= new Date(Date.UTC(2026, 10, 30)); d = new Date(d.getTime() + 86400000)) days.push(d.toISOString().slice(0, 10).replaceAll('-', ''));

test('retention keeps the 14 newest and the newest of each of the 12 most recent months', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'prune-'));
  try {
    make(dir, days.map((d) => name(d)));
    const res = sh('backup-prune.sh', [dir]);
    assert.equal(res.status, 0, res.stderr);
    const kept = left(dir);
    const daily = days.slice(-14).map((d) => name(d));
    // newest of each month for the months Jan to Nov 2026 (11 months): last day of each month, and 30 Nov is in the daily set
    const monthEnds = ['20260131', '20260228', '20260331', '20260430', '20260531', '20260630', '20260731', '20260831', '20260930', '20261031', '20261130'].map((d) => name(d));
    assert.deepEqual(kept, [...new Set([...daily, ...monthEnds])].sort());
    assert.equal(kept.length, 14 + 10); // 20261031 is not among the last 14 days, 20261130 is
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('only the 12 most recent months are kept, and several backups in one month collapse to the newest', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'prune-'));
  try {
    // 24 old months (one backup each, plus two on the same day in 2025-04), then 14 recent daily backups
    const monthly = [];
    for (let y = 2024; y <= 2025; y += 1) for (let m = 1; m <= 12; m += 1) monthly.push(`${y}${String(m).padStart(2, '0')}10`);
    const recent = days.slice(-14);
    make(dir, [...monthly.map((d) => name(d)), name('20250415', '030000'), name('20250415', '040000'), ...recent.map((d) => name(d))]);
    const res = sh('backup-prune.sh', [dir]);
    assert.equal(res.status, 0, res.stderr);
    const kept = left(dir);
    // The 12 most recent months among all backups: 2026-11 (recent days) and then 2025-12 back to 2025-02
    for (const d of ['20251210', '20251110', '20250210']) assert.ok(kept.includes(name(d)), d);
    for (const d of ['20250110', '20241210', '20240110']) assert.ok(!kept.includes(name(d)), `${d} is older than 12 months`);
    assert.ok(kept.includes(name('20250415', '040000')), 'the newest of the month stays');
    assert.ok(!kept.includes(name('20250415', '030000')) && !kept.includes(name('20250410')), 'earlier backups of that month go');
    for (const d of recent) assert.ok(kept.includes(name(d)), d);
    assert.equal(kept.length, 14 + 11); // 14 daily + the newest of each of the 11 other recent months
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a dry run removes nothing, and files that are not encrypted backups are never touched', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'prune-'));
  try {
    make(dir, [...days.slice(0, 40).map((d) => name(d)), 'bhc_backup_20260101_000000.sql', 'notes.txt', 'backup-key.txt']);
    const dry = sh('backup-prune.sh', ['--dry-run', dir]);
    assert.match(dry.stdout, /Would remove/);
    assert.equal(left(dir).length, 40 + 3);
    sh('backup-prune.sh', [dir]);
    for (const f of ['bhc_backup_20260101_000000.sql', 'notes.txt', 'backup-key.txt']) assert.ok(existsSync(path.join(dir, f)), f);
    assert.ok(left(dir).filter((f) => f.endsWith('.age')).length < 40);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an empty folder is fine', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'prune-'));
  try { assert.equal(sh('backup-prune.sh', [dir]).status, 0); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('backup.sh refuses to run without age or without a public key, and leaves no file behind', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bk-'));
  try {
    for (const env of [{}, { BACKUP_AGE_RECIPIENT: 'not-a-key' }]) {
      const res = sh('backup.sh', [], { ...env, BACKUP_DIR: dir, CONTAINER_CLI: 'false' });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /age.*not installed|BACKUP_AGE_RECIPIENT/);
      assert.equal(readdirSync(dir).length, 0);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the backup script has no plain-text path: it never writes a .sql file', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(path.join(root, 'scripts/backup.sh'), 'utf8');
  assert.doesNotMatch(text, />\s*"?\$BACKUP_FILE"?\s*$/m);
  assert.match(text, /age -r "\$BACKUP_AGE_RECIPIENT"/);
  assert.match(text, /\.sql\.age/);
});

test('restore.sh refuses an encrypted backup without the private key', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rs-'));
  try {
    const file = path.join(dir, name('20261130'));
    writeFileSync(file, 'x');
    const res = sh('restore.sh', [file], { BACKUP_AGE_IDENTITY: path.join(dir, 'missing.txt') });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /BACKUP_AGE_IDENTITY|age.*not installed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Neon mode: direct host, system roots for SSL, the URL never printed or put on a command line', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(path.join(root, 'scripts/backup.sh'), 'utf8');
  assert.match(text, /BACKUP_TARGET:-local/);
  assert.match(text, /sed 's\/-pooler\/\/'/); // direct host for pg_dump
  assert.match(text, /sslrootcert=system/);
  assert.match(text, /run --rm -e PGDUMP_URL /); // passed by name, so it is not in the process list
  assert.doesNotMatch(text, /echo[^\n]*\$\{?(SRC_URL|PGDUMP_URL|DATABASE_URL|BACKUP_DATABASE_URL|MIGRATE_DATABASE_URL)/); // names in a message are fine, values are not
  assert.doesNotMatch(text, /log_line[^\n]*(URL|PASSWORD)/);
});

test('a Neon backup without any URL fails clearly and writes nothing', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bk-'));
  try {
    const res = sh('backup.sh', [], { BACKUP_TARGET: 'neon', BACKUP_DIR: dir, BACKUP_AGE_RECIPIENT: 'age1abc', CONTAINER_CLI: 'false' });
    assert.notEqual(res.status, 0);
    assert.equal(readdirSync(dir).filter((f) => f.endsWith('.age')).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the schedule files exist: a daily systemd timer that catches up, and a Windows task', async () => {
  const { readFileSync } = await import('node:fs');
  const timer = readFileSync(path.join(root, 'scripts/schedule/bhc-backup.timer.in'), 'utf8');
  assert.match(timer, /OnCalendar=\*-\*-\* 02:00:00/);
  assert.match(timer, /Persistent=true/);
  const service = readFileSync(path.join(root, 'scripts/schedule/bhc-backup.service.in'), 'utf8');
  assert.match(service, /Type=oneshot/);
  assert.match(service, /ExecStart=\/bin\/sh scripts\/backup\.sh/);
  assert.match(service, /@REPO@/);
  const task = readFileSync(path.join(root, 'scripts/schedule/install-task.ps1'), 'utf8');
  assert.match(task, /New-ScheduledTaskTrigger -Daily/);
  assert.match(task, /StartWhenAvailable/);
  assert.equal(spawnSync('sh', ['-n', path.join(root, 'scripts/schedule/install-systemd.sh')]).status, 0);
});

test('restore-drill.sh refuses without the private key, and decrypt, restore, migrate, and the API checks are all in it', async () => {
  const { readFileSync } = await import('node:fs');
  const res = sh('restore-drill.sh', [], { BACKUP_DIR: tmpdir() });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /FAILED|age is not installed|BACKUP_AGE_IDENTITY|needed in \.env/);
  assert.equal(sh('restore-drill.sh', ['--bogus']).status, 2);
  const text = readFileSync(path.join(root, 'scripts/restore-drill.sh'), 'utf8');
  for (const step of ['age -d -i', 'scripts/restore.sh', 'scripts/migrate.js', 'npm test', 'drill-smoke.js', 'DROP DATABASE IF EXISTS']) assert.ok(text.includes(step), step);
  assert.doesNotMatch(text, /echo[^\n]*\$\{?(BHC_API_PASSWORD|POSTGRES_PASSWORD|DATABASE_URL)/);
});
