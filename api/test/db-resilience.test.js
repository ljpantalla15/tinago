import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';

// Neon-ready database access (BUILD_PLAN.md 11.7): 10 s timeout, one retry, no session-level settings, recovery after a restart.
process.env.PG_RETRY_DELAY_MS = '20';
const { app } = await import('../src/app.js');
const { pool, poolOptions, connect, query, withTransaction, isConnectionError, checkDatabase } = await import('../src/db.js');

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? files(path.join(dir, f)) : [path.join(dir, f)]));
const refused = () => Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });

after(async () => { await pool.end(); });

test('the pool waits 10 seconds for a connection and does not hold idle ones forever', () => {
  assert.equal(poolOptions.connectionTimeoutMillis, 10000);
  assert.ok(poolOptions.idleTimeoutMillis > 0);
  assert.ok(poolOptions.max >= 1);
  assert.ok(pool.listenerCount('error') >= 1, 'an idle connection that is closed must not crash the process');
});

test('no session-level settings and no named prepared statements anywhere in the API', () => {
  for (const file of files(srcDir).filter((f) => f.endsWith('.js'))) {
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(text, /set_config\([^)]*,\s*false\s*\)/, `${file}: set_config must be transaction-local (true)`);
    assert.doesNotMatch(text, /['"`]\s*SET\s+(SESSION|LOCAL)?\s*(app\.|search_path|statement_timeout|role|timezone)/i, `${file}: no session SET`);
    assert.doesNotMatch(text, /['"`]\s*(PREPARE|LISTEN|DEALLOCATE)\s/i, `${file}: no session prepared statements or LISTEN`);
    assert.doesNotMatch(text, /\{\s*name:\s*['"`][^}]*\btext:/, `${file}: no named prepared statements`);
  }
  assert.match(readFileSync(path.join(srcDir, 'db.js'), 'utf8'), /set_config\('app\.current_user_id', \$1, true\)/);
});

test('connection errors are told apart from statement errors', () => {
  for (const e of [refused(), { code: 'ECONNRESET' }, { code: '57P01' }, { code: '08006' }, new Error('timeout exceeded when trying to connect'), new Error('Connection terminated unexpectedly')]) assert.ok(isConnectionError(e), String(e.code || e.message));
  for (const e of [{ code: '23505' }, { code: '42P01' }, new Error('syntax error'), null]) assert.ok(!isConnectionError(e));
});

test('a failed first connection is tried once more, and a second failure is reported', async () => {
  const real = pool.connect.bind(pool);
  let calls = 0;
  pool.connect = async () => { calls += 1; if (calls === 1) throw refused(); return real(); };
  try {
    const client = await connect();
    client.release();
    assert.equal(calls, 2);
    calls = 0;
    pool.connect = async () => { calls += 1; throw refused(); };
    await assert.rejects(connect(), /ECONNREFUSED/);
    assert.equal(calls, 2); // one retry, not more
    calls = 0;
    pool.connect = async () => { calls += 1; throw Object.assign(new Error('password authentication failed'), { code: '28P01' }); };
    await assert.rejects(connect(), /password authentication/);
    assert.equal(calls, 1); // a wrong password is not retried
  } finally { pool.connect = real; }
});

test('a statement that already ran is never repeated, so a write cannot run twice', async () => {
  const real = pool.connect.bind(pool);
  let statements = 0;
  pool.connect = async () => ({ query: async () => { statements += 1; throw Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' }); }, release: () => {} });
  try {
    await assert.rejects(query('INSERT INTO zones (zone_name) VALUES ($1)', ['x']), /Connection terminated/);
    assert.equal(statements, 1);
  } finally { pool.connect = real; }
});

test('a transaction that dies on the connection throws the connection away instead of reusing it', async () => {
  const real = pool.connect.bind(pool);
  const log = [];
  pool.connect = async () => ({
    query: async (sql) => { log.push(sql); if (/set_config/.test(sql)) throw Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' }); if (sql === 'ROLLBACK') throw new Error('gone'); return {}; },
    release: (destroy) => log.push(`release:${destroy}`),
  });
  try {
    await assert.rejects(withTransaction({ id: 1 }, async () => 'never'), /Connection terminated/);
    assert.equal(log.at(-1), 'release:true');
  } finally { pool.connect = real; }
});

test('the health check retries once, and a database that stays away gives 503 with Retry-After, not 500', async () => {
  const real = pool.connect.bind(pool);
  let calls = 0;
  pool.connect = async () => { calls += 1; if (calls <= 2) throw refused(); return real(); };
  try {
    await checkDatabase(); // fails twice inside connect() for the first SELECT, then the retried SELECT gets through
    assert.equal(calls, 3);
    pool.connect = async () => { throw refused(); };
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'database_unavailable');
    assert.equal(res.headers['retry-after'], '5');
    assert.doesNotMatch(JSON.stringify(res.body), /127\.0\.0\.1|ECONNREFUSED/); // no host or driver text to the caller
  } finally { pool.connect = real; }
});

// The real thing: stop the local database in the middle of a run and start it again.
// Runs only when Podman is there and the database container is running.
const container = process.env.BHC_DB_CONTAINER || 'bhc-v2-db-1';
const podman = (...args) => spawnSync('podman', args, { encoding: 'utf8' });
const isRunning = () => podman('inspect', '-f', '{{.State.Running}}', container).stdout?.trim() === 'true';
const dbRunning = isRunning();

test('the API survives a database stop and start and answers again without a restart', { skip: !dbRunning && `container ${container} is not running` }, async () => {
  const login = await request(app).post('/api/auth/login').send({ username: 'bhw1', password: 'Demo#12345' });
  assert.equal(login.status, 200);
  const token = login.body.token;
  assert.equal((await request(app).get('/api/health')).status, 200);
  assert.equal((await request(app).get('/api/households').set('Authorization', `Bearer ${token}`)).status, 200); // opens pool connections

  podman('stop', '-t', '2', container); // rootless Podman may exit 125 on a network cleanup message even when it stopped, so check the state
  assert.equal(isRunning(), false, 'the database is stopped');
  try {
    const down = await request(app).get('/api/health');
    assert.equal(down.status, 503, 'a stopped database is a 503, not a crash');
    const downData = await request(app).get('/api/households').set('Authorization', `Bearer ${token}`);
    assert.ok([401, 503].includes(downData.status));
  } finally {
    podman('start', container);
    assert.equal(isRunning(), true, 'the database is started again');
  }

  let ok = false;
  for (let i = 0; i < 40 && !ok; i += 1) {
    await new Promise((r) => setTimeout(r, 1000));
    ok = (await request(app).get('/api/health')).status === 200;
  }
  assert.ok(ok, 'health is ok again after the database is back');
  const again = await request(app).get('/api/households').set('Authorization', `Bearer ${token}`);
  assert.equal(again.status, 200, 'a signed-in request works again with the same token');
  const fresh = await request(app).post('/api/auth/login').send({ username: 'bhw1', password: 'Demo#12345' });
  assert.equal(fresh.status, 200);
});
