#!/usr/bin/env node
// Migration runner (BUILD_PLAN.md 11.7). Applies, in order:
//   database/*.sql            schema and API role
//   database/seed/*.sql       synthetic demo data, ONLY when BHC_ENV=test (or --seed)
//   database/migrations/*.sql later changes
// Each file runs in its own transaction and is recorded in schema_migrations. A recorded file is skipped, so a second run applies nothing.
// The same script runs against Podman PostgreSQL and Neon.
//
// Connection: MIGRATE_DATABASE_URL (the owner role), or DATABASE_URL. The URL is never printed.
// BHC_API_PASSWORD sets the password of the bhc_api role. It is required when this run creates the role.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_DIR = process.env.BHC_DATABASE_DIR || path.resolve(here, '../database');
const LOCK_ID = 727001;

/** The files to apply, in order, as { name, file, kind }. `name` is what schema_migrations records. */
export function listFiles(dbDir = DEFAULT_DB_DIR, { seed = false } = {}) {
  const sql = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort() : []);
  const rel = (sub, f) => path.posix.join('database', sub, f).replace('database//', 'database/');
  const out = [];
  for (const f of sql(dbDir)) out.push({ name: `database/${f}`, file: path.join(dbDir, f), kind: 'base' });
  if (seed) for (const f of sql(path.join(dbDir, 'seed'))) out.push({ name: rel('seed', f), file: path.join(dbDir, 'seed', f), kind: 'seed' });
  for (const f of sql(path.join(dbDir, 'migrations'))) out.push({ name: rel('migrations', f), file: path.join(dbDir, 'migrations', f), kind: 'migration' });
  return out;
}

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function loadPg() {
  try { return (await import('pg')).default; } catch { return createRequire(path.resolve(here, '../api/package.json'))('pg'); }
}

/**
 * Applies what is missing. Returns { applied: [names], skipped: [names], changed: [names] }.
 * `log` receives plain progress lines. Pass a connected pg client.
 */
export async function migrate(client, { dbDir = DEFAULT_DB_DIR, seed = false, apiPassword = process.env.BHC_API_PASSWORD, log = () => {} } = {}) {
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]); // two runs at once would race
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Map((await client.query('SELECT name, checksum FROM schema_migrations')).rows.map((r) => [r.name, r.checksum]));
    const files = listFiles(dbDir, { seed });
    const result = { applied: [], skipped: [], changed: [] };

    // A database made by the old initdb folder has the schema but no record. Record the base files once, then carry on.
    if (done.size === 0 && (await client.query("SELECT to_regclass('public.households') AS t")).rows[0].t) {
      for (const f of files.filter((x) => x.kind !== 'migration')) {
        const text = fs.readFileSync(f.file, 'utf8');
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2) ON CONFLICT DO NOTHING', [f.name, sha(text)]);
        done.set(f.name, sha(text));
        log(`Adopted ${f.name} (already in this database).`);
      }
    }

    let roleCreatedHere = false;
    for (const f of files) {
      const text = fs.readFileSync(f.file, 'utf8');
      const checksum = sha(text);
      if (done.has(f.name)) {
        result.skipped.push(f.name);
        if (done.get(f.name) !== checksum) result.changed.push(f.name);
        continue;
      }
      if (f.name === 'database/02_api_role.sql') roleCreatedHere = true;
      log(`Applying ${f.name}...`);
      try {
        await client.query('BEGIN');
        await client.query(text);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [f.name, checksum]);
        if (f.name === 'database/02_api_role.sql') await setApiPassword(client, apiPassword, true);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`${f.name} failed: ${err.message}`);
      }
      result.applied.push(f.name);
    }
    // The password is also refreshed on later runs when it is given, so it can be rotated (BUILD_PLAN.md 13.6).
    if (!roleCreatedHere && apiPassword) await setApiPassword(client, apiPassword, false);
    return result;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]);
  }
}

async function setApiPassword(client, password, required) {
  if (!password) {
    if (required) throw new Error('BHC_API_PASSWORD is required when the bhc_api role is created. The default password must never stay.');
    return;
  }
  const { rows } = await client.query("SELECT format('ALTER ROLE bhc_api PASSWORD %L', $1::text) AS sql", [password]);
  await client.query(rows[0].sql);
}

async function main() {
  const url = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Set MIGRATE_DATABASE_URL (the owner role) or DATABASE_URL.');
  const seed = process.argv.includes('--seed') || process.env.BHC_ENV === 'test';
  const pg = await loadPg();
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    const res = await migrate(client, { seed, log: (m) => console.log(m) });
    for (const n of res.changed) console.warn(`Warning: ${n} has changed since it was applied. It is not applied again.`);
    console.log(res.applied.length ? `Applied ${res.applied.length} file(s).` : 'Nothing to apply. The database is up to date.');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => { console.error(`Migration failed: ${err.message}`); process.exit(1); });
}
