import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, query } from '../src/db.js';
import { DEMO_USERNAMES, findDemoAccounts, assertNoDemoAccounts, DemoAccountsError } from '../src/guard.js';
import { createFirstAdmin } from '../src/admin.js';

// BUILD_PLAN.md 13.1: demo data never meets real data, and the first Admin has no default password.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
after(async () => { await pool.end(); });

test('the demo usernames are the four from the plan', () => {
  assert.deepEqual(DEMO_USERNAMES, ['admin1', 'bhw1', 'bhw2', 'midwife1']);
});

test('findDemoAccounts lists the demo accounts in the test database', async () => {
  const found = await findDemoAccounts(query);
  for (const u of ['admin1', 'bhw1', 'bhw2']) assert.ok(found.includes(u), u);
});

test('in test the guard allows demo accounts, in production it refuses and names them', async () => {
  await assertNoDemoAccounts(query, 'test');
  await assert.rejects(assertNoDemoAccounts(query, 'production'), /demo accounts exist \(.*admin1/);
  const clean = async () => ({ rows: [] });
  await assertNoDemoAccounts(clean, 'production'); // a clean database passes
});

test('the server will not start with BHC_ENV=production on a database that has demo accounts', () => {
  const res = spawnSync('node', ['src/server.js'], {
    cwd: path.join(root, 'api'), encoding: 'utf8', timeout: 20000,
    env: { ...process.env, BHC_ENV: 'production', NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), PORT: '3999' },
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Refusing to run in production: demo accounts exist/);
  assert.doesNotMatch(res.stdout, /server running/);
});

test('a BHC_ENV that is neither production nor test is refused', () => {
  const res = spawnSync('node', ['-e', "import('./src/config.js')"], { cwd: path.join(root, 'api'), encoding: 'utf8', env: { ...process.env, BHC_ENV: 'staging' } });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /BHC_ENV must be/);
});

test('the demo seed lives in database/seed and the runner loads it only when asked', async () => {
  const { listFiles } = await import('../../scripts/migrate.js');
  const names = (opts) => listFiles(undefined, opts).map((f) => f.name);
  assert.ok(!names({}).some((n) => n.includes('seed/')));
  assert.ok(!names({ seed: false }).some((n) => n.includes('demo')));
  assert.ok(names({ seed: true }).includes('database/seed/03_demo_seed.sql'));
  assert.equal(spawnSync('test', ['-f', path.join(root, 'database/03_demo_seed.sql')]).status === 0, false);
});

test('createFirstAdmin checks the input, and refuses when an Admin exists', async () => {
  const good = { username: 'first.admin', password: 'a-long-enough-pass', fullName: 'First Admin' };
  await assert.rejects(createFirstAdmin({ ...good, username: 'BAD NAME' }), /username/);
  await assert.rejects(createFirstAdmin({ ...good, password: 'short' }), /at least 12/);
  await assert.rejects(createFirstAdmin({ ...good, password: 'xx-first.admin-xx' }), /username/);
  await assert.rejects(createFirstAdmin({ ...good, fullName: '  ' }), /full name/);
  // The test database already has admin1, so a real insert is refused and nothing is written
  await assert.rejects(createFirstAdmin(good), /already exists/);
  assert.equal((await query("SELECT count(*)::int AS n FROM users WHERE username = 'first.admin'")).rows[0].n, 0);
});

test('createFirstAdmin creates an Admin with a hashed password when none exists', async () => {
  const calls = [];
  const fakeTx = async (user, fn) => fn({ query: async (sql, params) => { calls.push({ sql, params }); return sql.startsWith('SELECT') ? { rows: [] } : { rows: [{ id: 1, username: params[0] }] }; } });
  const out = await createFirstAdmin({ username: 'first.admin', password: 'a-long-enough-pass', fullName: ' First Admin ' }, fakeTx);
  assert.equal(out.username, 'first.admin');
  const insert = calls.find((c) => c.sql.startsWith('INSERT'));
  assert.match(insert.params[1], /^\$2[aby]\$12\$/); // bcrypt, cost 12
  assert.notEqual(insert.params[1], 'a-long-enough-pass');
  assert.equal(insert.params[2], 'First Admin');
});

test('a failed check is not reported as demo accounts', async () => {
  const demo = async () => ({ rows: [{ username: 'admin1' }] });
  await assert.rejects(assertNoDemoAccounts(demo, 'production'), (e) => e instanceof DemoAccountsError && e.usernames[0] === 'admin1');
  const down = async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); };
  await assert.rejects(assertNoDemoAccounts(down, 'production'), (e) => !(e instanceof DemoAccountsError) && e.code === 'ECONNREFUSED');
});

test('in production, a database that cannot be reached answers 503 database_unavailable, not unsafe_database', () => {
  const script = `
    const { app } = await import('./src/app.js');
    const server = app.listen(0, async () => {
      const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/health');
      console.log(JSON.stringify({ status: r.status, body: await r.json() }));
      server.close(); process.exit(0);
    });`;
  const res = spawnSync('node', ['--input-type=module', '-e', script], {
    cwd: path.join(root, 'api'), encoding: 'utf8', timeout: 60000,
    env: { ...process.env, BHC_ENV: 'production', NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/none', PG_RETRY_DELAY_MS: '10' },
  });
  const out = JSON.parse(res.stdout.trim().split('\n').pop());
  assert.equal(out.status, 503);
  assert.notEqual(out.body.error.code, 'unsafe_database');
  assert.doesNotMatch(res.stderr, /nothing@/); // the password never reaches the log
});
