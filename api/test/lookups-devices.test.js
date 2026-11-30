import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';
import { LOOKUPS } from '@bhc/shared';

let bhw1, bhw2, admin;
const made = [];

before(async () => {
  const login = async (username) => (await request(app).post('/api/auth/login').send({ username, password: 'Demo#12345' })).body.token;
  [bhw1, bhw2, admin] = await Promise.all([login('bhw1'), login('bhw2'), login('admin1')]);
});
after(async () => { await pool.end(); });

const auth = (t) => ({ Authorization: `Bearer ${t}` });

test('GET /api/lookups needs a token', async () => {
  assert.equal((await request(app).get('/api/lookups')).status, 401);
});

test('GET /api/lookups returns every code list, zones, and masterlist categories', async () => {
  for (const token of [bhw1, admin]) {
    const res = await request(app).get('/api/lookups').set(auth(token));
    assert.equal(res.status, 200);
    for (const name of Object.keys(LOOKUPS)) {
      assert.ok(Array.isArray(res.body[name]) && res.body[name].length > 0, name);
      assert.deepEqual(res.body[name].map((e) => e.code), LOOKUPS[name].map((e) => e.code));
    }
    assert.equal(res.body.education_levels.length, 15);
    assert.equal(res.body.water_sources.find((w) => w.code === 'LV3').print_code, 'Lv III');
    assert.equal(res.body.masterlist_categories.length, 4);
    assert.ok(res.body.zones.length >= 3 && res.body.zones[0].name);
  }
});

test('POST /api/devices registers a phone for a BHW, and a retry returns the same device', async () => {
  const id = randomUUID();
  made.push(id);
  const first = await request(app).post('/api/devices').set(auth(bhw1)).send({ id, label: 'Test phone' });
  assert.equal(first.status, 201);
  assert.equal(first.body.id, id);
  assert.equal(first.body.label, 'Test phone');
  assert.equal(first.body.revoked_at, null);
  assert.ok(first.body.last_seen_at);
  const again = await request(app).post('/api/devices').set(auth(bhw1)).send({ id });
  assert.equal(again.status, 200);
  assert.equal(again.body.id, id);
  assert.equal((await query('SELECT count(*)::int AS n FROM devices WHERE id = $1', [id])).rows[0].n, 1);
});

test('POST /api/devices without an id makes one, and bad input returns 400', async () => {
  const res = await request(app).post('/api/devices').set(auth(bhw1)).send({});
  assert.equal(res.status, 201);
  assert.match(res.body.id, /^[0-9a-f-]{36}$/);
  made.push(res.body.id);
  assert.equal((await request(app).post('/api/devices').set(auth(bhw1)).send({ id: 'nope' })).status, 400);
  assert.equal((await request(app).post('/api/devices').set(auth(bhw1)).send({ label: 'x'.repeat(101) })).status, 400);
});

test('POST /api/devices is BHW only, and another account cannot take a device', async () => {
  assert.equal((await request(app).post('/api/devices').send({})).status, 401);
  assert.equal((await request(app).post('/api/devices').set(auth(admin)).send({})).status, 403);
  const id = made[0];
  const res = await request(app).post('/api/devices').set(auth(bhw2)).send({ id });
  assert.equal(res.status, 403);
});

test('DELETE /api/devices/:id is Admin only, revokes without deleting, and is repeatable', async () => {
  const id = made[0];
  assert.equal((await request(app).delete(`/api/devices/${id}`).set(auth(bhw1))).status, 403);
  assert.equal((await request(app).delete(`/api/devices/${id}`)).status, 401);
  const res = await request(app).delete(`/api/devices/${id}`).set(auth(admin));
  assert.equal(res.status, 200);
  assert.ok(res.body.revoked_at);
  const again = await request(app).delete(`/api/devices/${id}`).set(auth(admin));
  assert.equal(again.body.revoked_at, res.body.revoked_at);
  assert.equal((await query('SELECT count(*)::int AS n FROM devices WHERE id = $1', [id])).rows[0].n, 1);
});

test('a revoked device cannot register again', async () => {
  const res = await request(app).post('/api/devices').set(auth(bhw1)).send({ id: made[0] });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'device_revoked');
});

test('DELETE /api/devices with an unknown or bad id returns 404 or 400', async () => {
  assert.equal((await request(app).delete(`/api/devices/${randomUUID()}`).set(auth(admin))).status, 404);
  assert.equal((await request(app).delete('/api/devices/not-a-uuid').set(auth(admin))).status, 400);
});
