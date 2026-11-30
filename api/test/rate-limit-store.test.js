import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { pool, query } from '../src/db.js';
import { createLimiter, PgRateLimitStore } from '../src/rateLimit.js';
import { config } from '../src/config.js';
import defaultApp, { app as namedApp } from '../src/app.js';

// BUILD_PLAN.md 11.13: counts shared between copies of the API, a Vercel-ready export, and pool settings.
const tag = `t-${process.pid}-${Date.now()}`;
const limiter = (name, over = {}) => createLimiter({ name: `${tag}-${name}`, windowMs: 60000, max: 3, message: 'Too many tries.', store: 'pg', ...over });
// Each call makes a separate app AND a separate limiter, the way two copies of the API on Vercel are separate.
const makeApp = (lim) => { const a = express(); a.post('/hit', lim, (req, res) => res.json({ ok: true })); return a; };

after(async () => {
  await query("DELETE FROM rate_limits WHERE key LIKE $1", [`${tag}%`]);
  await pool.end();
});

test('the app is exported as default (for Vercel) and by name (for the tests)', () => {
  assert.equal(typeof defaultApp, 'function');
  assert.equal(defaultApp, namedApp);
});

test('the default store is memory for tests and local work, and pg in production', () => {
  assert.equal(config.rateLimitStore, process.env.BHC_ENV === 'production' ? 'pg' : 'memory');
});

test('a limit is shared by two separate app instances: 2 hits on A and 2 on B stop at the 4th', async () => {
  const a = makeApp(limiter('shared'));
  const b = makeApp(limiter('shared'));
  assert.equal((await request(a).post('/hit')).status, 200); // total 1
  assert.equal((await request(a).post('/hit')).status, 200); // total 2
  assert.equal((await request(b).post('/hit')).status, 200); // total 3, counted from A's hits too
  const blocked = await request(b).post('/hit'); // total 4 > max 3
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'rate_limited');
  assert.equal(blocked.body.error.message, 'Too many tries.');
  assert.equal((await request(a).post('/hit')).status, 429); // and A sees the block that B caused
  assert.ok(blocked.headers['ratelimit-limit'], 'standard rate limit headers are sent');
});

test('with the memory store two instances do not share (this is why production uses pg)', async () => {
  const a = makeApp(limiter('mem', { store: 'memory' }));
  const b = makeApp(limiter('mem', { store: 'memory' }));
  for (let i = 0; i < 3; i += 1) assert.equal((await request(a).post('/hit')).status, 200);
  assert.equal((await request(a).post('/hit')).status, 429);
  assert.equal((await request(b).post('/hit')).status, 200, 'B has its own count');
});

test('different limiters and different clients keep separate counts', async () => {
  const one = makeApp(limiter('one'));
  const two = makeApp(limiter('two'));
  for (let i = 0; i < 4; i += 1) await request(one).post('/hit');
  assert.equal((await request(one).post('/hit')).status, 429);
  assert.equal((await request(two).post('/hit')).status, 200);
  const perDevice = express();
  perDevice.use(express.json());
  perDevice.post('/hit', limiter('dev', { keyGenerator: (req) => String(req.body?.device_id) }), (req, res) => res.json({}));
  for (let i = 0; i < 3; i += 1) await request(perDevice).post('/hit').send({ device_id: 'A' });
  assert.equal((await request(perDevice).post('/hit').send({ device_id: 'A' })).status, 429);
  assert.equal((await request(perDevice).post('/hit').send({ device_id: 'B' })).status, 200);
});

test('a window that has ended starts a new count', async () => {
  const a = makeApp(limiter('window'));
  for (let i = 0; i < 4; i += 1) await request(a).post('/hit');
  assert.equal((await request(a).post('/hit')).status, 429);
  await query("UPDATE rate_limits SET reset_at = now() - interval '1 second' WHERE key LIKE $1", [`${tag}-window:%`]);
  assert.equal((await request(a).post('/hit')).status, 200);
  const row = (await query("SELECT hits FROM rate_limits WHERE key LIKE $1", [`${tag}-window:%`])).rows[0];
  assert.equal(row.hits, 1);
});

test('the store counts exactly under parallel hits from two instances', async () => {
  const s1 = new PgRateLimitStore(`${tag}-par:`);
  const s2 = new PgRateLimitStore(`${tag}-par:`);
  s1.init({ windowMs: 60000 }); s2.init({ windowMs: 60000 });
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? s1 : s2).increment('k')));
  assert.deepEqual(results.map((r) => r.totalHits).sort((x, y) => x - y), Array.from({ length: 20 }, (_, i) => i + 1));
  await s1.decrement('k');
  assert.equal((await s2.increment('k')).totalHits, 20);
  await s1.resetKey('k');
  assert.equal((await s2.increment('k')).totalHits, 1);
});

test('if the counter cannot be reached the request goes through', async () => {
  const lim = createLimiter({ name: `${tag}-down`, windowMs: 60000, max: 1, message: 'x', store: 'pg' });
  const a = makeApp(lim);

  const broken = express();
  const { default: rateLimit } = await import('express-rate-limit');
  const store = new PgRateLimitStore('x:', { run: async () => { throw new Error('connection lost'); } });
  broken.post('/hit', rateLimit({ windowMs: 1000, max: 1, store, passOnStoreError: true, validate: false }), (req, res) => res.json({ ok: true }));
  assert.equal((await request(broken).post('/hit')).status, 200);
  assert.equal((await request(broken).post('/hit')).status, 200);
  assert.equal((await request(a).post('/hit')).status, 200);
});

test('the Vercel entry only re-exports the app, and the project needs no timers or disk writes', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(import.meta.dirname, '..');
  const entry = await import(path.join(root, 'index.js'));
  assert.equal(entry.default, defaultApp);
  const vercel = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.deepEqual(vercel.regions, ['sin1']);
  assert.doesNotMatch(JSON.stringify(vercel), /DATABASE_URL|JWT_SECRET|password/i, 'no secrets in vercel.json');
  const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? files(path.join(dir, f)) : [path.join(dir, f)]));
  for (const f of files(path.join(root, 'src')).filter((x) => x.endsWith('.js') && !x.endsWith('server.js'))) {
    const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(text, /setInterval\(|node-cron|\.schedule\(/, `${f}: no timers or background jobs`);
    assert.doesNotMatch(text, /writeFile|appendFile|createWriteStream|mkdirSync/, `${f}: no disk writes`);
  }
  const db = readFileSync(path.join(root, 'src/db.js'), 'utf8');
  assert.match(db, /onVercel \? 5000 : 30000/);
  assert.match(db, /onVercel \? 3 : 10/);
  assert.match(db, /if \(onVercel\) attachDatabasePool\(pool\)/);
});
