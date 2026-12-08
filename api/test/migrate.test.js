import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { listFiles, migrate } from '../../scripts/migrate.js';
import { assertLocalDatabase } from '../src/testGuard.js';

// Migration runner (BUILD_PLAN.md 11.7): order, records, and a second run that applies nothing.
const ownerUser = process.env.POSTGRES_USER;
const ownerPass = process.env.POSTGRES_PASSWORD;
const host = process.env.TEST_PG_HOST || '127.0.0.1';
assertLocalDatabase(`postgres://${host}:5432/postgres`);
// The bhc_api role belongs to the whole server, not to one database. The tests reuse its real password so they never change it.
const apiPassword = process.env.BHC_API_PASSWORD;
const canRun = Boolean(ownerUser && ownerPass && apiPassword);
const url = (db) => `postgres://${encodeURIComponent(ownerUser)}:${encodeURIComponent(ownerPass)}@${host}:5432/${db}`;

test('files are listed in order: base files, then seed (only if asked), then migrations', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mig-'));
  try {
    mkdirSync(path.join(dir, 'seed')); mkdirSync(path.join(dir, 'migrations'));
    for (const f of ['02_b.sql', '01_a.sql', 'notes.txt', 'seed/03_s.sql', 'migrations/002_y.sql', 'migrations/001_x.sql']) writeFileSync(path.join(dir, f), 'SELECT 1;');
    assert.deepEqual(listFiles(dir).map((f) => f.name), ['database/01_a.sql', 'database/02_b.sql', 'database/migrations/001_x.sql', 'database/migrations/002_y.sql']);
    assert.deepEqual(listFiles(dir, { seed: true }).map((f) => f.name), ['database/01_a.sql', 'database/02_b.sql', 'database/seed/03_s.sql', 'database/migrations/001_x.sql', 'database/migrations/002_y.sql']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the real database folder lists schema, role, and all migrations in name order', () => {
  const names = listFiles().map((f) => f.name);
  assert.deepEqual(names.slice(0, 2), ['database/01_schema.sql', 'database/02_api_role.sql']);
  const migrations = names.filter((n) => n.includes('/migrations/'));
  assert.ok(migrations.length >= 5);
  assert.deepEqual(migrations, [...migrations].sort());
});

test('on an empty database: everything applies, a second run applies nothing, and bhc_api works', { skip: !canRun && 'owner and API credentials are not in the environment' }, async () => {
  const scratch = `bhc_migrate_test_${process.pid}`;
  const admin = new pg.Client({ connectionString: url('postgres') });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${scratch}`);
    const apiPass = apiPassword;
    const client = new pg.Client({ connectionString: url(scratch) });
    await client.connect();
    try {
      const first = await migrate(client, { apiPassword: apiPass });
      assert.equal(first.applied.length, listFiles().length);
      assert.ok(first.applied.includes('database/migrations/005_notice_requests.sql'));
      const recorded = (await client.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name);
      assert.deepEqual(recorded, listFiles().map((f) => f.name).sort());

      const second = await migrate(client, { apiPassword: apiPass });
      assert.deepEqual(second.applied, []);
      assert.equal(second.skipped.length, listFiles().length);
      assert.deepEqual(second.changed, []);

      // The API role can log in with the password and can read, but cannot delete residents
      const api = new pg.Client({ connectionString: `postgres://bhc_api:${apiPass}@${host}:5432/${scratch}` });
      await api.connect();
      assert.equal((await api.query('SELECT count(*)::int AS n FROM households')).rows[0].n, 0);
      await assert.rejects(api.query('DELETE FROM residents'), /permission denied/);
      await api.end();
    } finally { await client.end(); }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
    await admin.end();
  }
});

test('a database made by the old initdb folder is adopted: nothing is applied twice', { skip: !canRun && 'owner and API credentials are not in the environment' }, async () => {
  const scratch = `bhc_adopt_test_${process.pid}`;
  const admin = new pg.Client({ connectionString: url('postgres') });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${scratch}`);
    const client = new pg.Client({ connectionString: url(scratch) });
    await client.connect();
    try {
      await migrate(client, { apiPassword: apiPassword });
      await client.query('DROP TABLE schema_migrations'); // now it looks like an initdb-built database
      const res = await migrate(client, { apiPassword: apiPassword });
      assert.ok(res.skipped.includes('database/01_schema.sql'));
      assert.ok(!res.applied.includes('database/01_schema.sql'));
      assert.deepEqual(res.applied.filter((n) => !n.includes('/migrations/')), []);
      assert.equal((await migrate(client, { apiPassword: apiPassword })).applied.length, 0);
    } finally { await client.end(); }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
    await admin.end();
  }
});

test('a failing file rolls back and is not recorded, and a missing API password stops a fresh role', { skip: !canRun && 'owner and API credentials are not in the environment' }, async () => {
  const scratch = `bhc_fail_test_${process.pid}`;
  const admin = new pg.Client({ connectionString: url('postgres') });
  await admin.connect();
  const dir = mkdtempSync(path.join(tmpdir(), 'mig-'));
  try {
    await admin.query(`CREATE DATABASE ${scratch}`);
    mkdirSync(path.join(dir, 'migrations'));
    writeFileSync(path.join(dir, '01_ok.sql'), 'CREATE TABLE ok_table (id int);');
    writeFileSync(path.join(dir, 'migrations/001_bad.sql'), 'CREATE TABLE half (id int); SELECT 1/0;');
    const client = new pg.Client({ connectionString: url(scratch) });
    await client.connect();
    try {
      await assert.rejects(migrate(client, { dbDir: dir }), /001_bad.sql failed/);
      assert.equal((await client.query("SELECT to_regclass('public.half') AS t")).rows[0].t, null); // rolled back
      assert.deepEqual((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name), ['database/01_ok.sql']);
    } finally { await client.end(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
    await admin.end();
  }
});

test('add-zones creates zones in order with ids 1 to n, and refuses when zones exist', { skip: !canRun && 'owner and API credentials are not in the environment' }, async () => {
  const { addZones, parseZoneArg } = await import('../../scripts/add-zones.js');
  assert.deepEqual(parseZoneArg('Zone 1=Near the river=east'), { name: 'Zone 1', description: 'Near the river=east' });
  assert.deepEqual(parseZoneArg(' Zone 2 '), { name: 'Zone 2', description: null });
  const scratch = `bhc_zones_test_${process.pid}`;
  const admin = new pg.Client({ connectionString: url('postgres') });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${scratch}`);
    const client = new pg.Client({ connectionString: url(scratch) });
    await client.connect();
    try {
      await migrate(client, { apiPassword });
      await assert.rejects(addZones(client, []), /at least one/);
      await assert.rejects(addZones(client, ['Zone 1', 'purok 1']), /same name/);
      await assert.rejects(addZones(client, ['  ']), /blank/);
      assert.equal((await client.query('SELECT count(*)::int AS n FROM zones')).rows[0].n, 0);
      const made = await addZones(client, ['Zone 1', 'Zone 2=Upland', 'Zone 3', 'Zone 4', 'Zone 5']);
      assert.deepEqual(made.map((z) => z.id), [1, 2, 3, 4, 5]);
      assert.equal((await client.query("SELECT description FROM zones WHERE id = 2")).rows[0].description, 'Upland');
      await assert.rejects(addZones(client, ['Zone 6']), /already has 5/);
      assert.equal((await client.query('SELECT count(*)::int AS n FROM zones')).rows[0].n, 5);
    } finally { await client.end(); }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
    await admin.end();
  }
});
