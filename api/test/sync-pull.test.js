import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';

let bhw1, bhw2, admin, dev1, dev2;
const tag = `Pul${Math.random().toString(36).slice(2, 7)}`;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const pull = (token, device, qs = '') => request(app).get(`/api/sync/pull?device_id=${device}${qs}`).set(auth(token));
const push = (token, device, ops) => request(app).post('/api/sync/push').set(auth(token)).send({ device_id: device, ops });
const op = (entity, action, uuid, payload = {}, base_version) => ({ op_id: randomUUID(), entity, action, uuid, payload, ...(base_version ? { base_version } : {}) });

/** Walks the feed from `since` until has_more is false. */
async function pullAll(token, device, since = 0, limit = 200) {
  const households = new Map();
  const residents = new Map();
  let cursor = since;
  let pages = 0;
  for (;;) {
    const res = await pull(token, device, `&since=${cursor}&limit=${limit}`);
    assert.equal(res.status, 200);
    pages += 1;
    res.body.households.forEach((h) => households.set(h.uuid, h));
    res.body.residents.forEach((r) => residents.set(r.uuid, r));
    cursor = res.body.cursor;
    if (!res.body.has_more) return { households, residents, cursor, pages };
  }
}

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [bhw1, bhw2, admin] = await Promise.all([login('bhw1'), login('bhw2'), login('admin1')]);
  dev1 = (await request(app).post('/api/devices').set(auth(bhw1)).send({ label: 'pull test 1' })).body.id;
  dev2 = (await request(app).post('/api/devices').set(auth(bhw2)).send({ label: 'pull test 2' })).body.id;
});
after(async () => {
  await query('UPDATE residents SET is_active = false WHERE last_name = $1', [tag]);
  await pool.end();
});

test('pull needs a token, the BHW role, and a good device', async () => {
  assert.equal((await request(app).get(`/api/sync/pull?device_id=${dev1}`)).status, 401);
  assert.equal((await pull(admin, dev1)).status, 403);
  assert.equal((await pull(bhw1, randomUUID())).body.error.code, 'device_not_registered');
  assert.equal((await pull(bhw1, dev2)).status, 403);
  const revoked = (await request(app).post('/api/devices').set(auth(bhw1)).send({})).body.id;
  await request(app).delete(`/api/devices/${revoked}`).set(auth(admin));
  assert.equal((await pull(bhw1, revoked)).body.error.code, 'device_revoked');
  assert.equal((await request(app).get('/api/sync/pull').set(auth(bhw1))).status, 400);
  assert.equal((await pull(bhw1, dev1, '&since=-1')).status, 400);
  assert.equal((await pull(bhw1, dev1, '&limit=0')).status, 400);
  assert.equal((await pull(bhw1, dev1, '&limit=501')).status, 400);
});

test('first pull (since=0) returns every household and resident in the assigned purok, with uuids and versions', async () => {
  const { households, residents, cursor } = await pullAll(bhw1, dev1);
  const dbHh = (await query('SELECT uuid::text AS uuid FROM households WHERE zone_id = 1')).rows.map((r) => r.uuid);
  assert.deepEqual([...households.keys()].sort(), dbHh.sort());
  const dbRes = (await query('SELECT r.uuid::text AS uuid FROM residents r JOIN households h ON h.id = r.household_id WHERE h.zone_id = 1')).rows.map((r) => r.uuid);
  assert.deepEqual([...residents.keys()].sort(), dbRes.sort());
  for (const h of households.values()) {
    assert.equal(h.zone_id, 1);
    assert.match(h.household_no, /-BHCT-\d{5}$/);
    assert.ok(h.row_version >= 1);
  }
  for (const r of residents.values()) {
    assert.ok(households.has(r.household_uuid));
    assert.match(r.birth_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(r.medical_conditions));
  }
  assert.ok(cursor > 0);
});

test('cursor paging: small pages add up to the same result', async () => {
  const big = await pullAll(bhw1, dev1, 0, 200);
  const small = await pullAll(bhw1, dev1, 0, 3);
  assert.ok(small.pages > big.pages);
  assert.deepEqual([...small.residents.keys()].sort(), [...big.residents.keys()].sort());
  assert.deepEqual([...small.households.keys()].sort(), [...big.households.keys()].sort());
  assert.equal(small.cursor, big.cursor);
  const first = await pull(bhw1, dev1, '&since=0&limit=3');
  assert.equal(first.body.has_more, true);
  assert.ok(first.body.cursor > 0 && first.body.cursor < big.cursor);
});

test('an empty pull at the cursor returns nothing and keeps the cursor', async () => {
  const { cursor } = await pullAll(bhw1, dev1);
  const res = await pull(bhw1, dev1, `&since=${cursor}`);
  assert.equal(res.body.has_more, false);
  assert.deepEqual(res.body.households, []);
  assert.deepEqual(res.body.residents, []);
  assert.equal(res.body.cursor, cursor);
});

test('a pull after a change returns only what changed, in its newest state', async () => {
  const hh = randomUUID();
  const head = randomUUID();
  const { cursor: c0 } = await pullAll(bhw1, dev1);
  const made = await push(bhw1, dev1, [
    op('household', 'create', hh, { zone_id: 1, date_of_visit: '2026-11-05' }),
    op('resident', 'create', head, { household_uuid: hh, last_name: tag, first_name: 'Pull', relation_to_head: 'HEAD', birth_date: '1988-08-08', sex: 'M', civil_status_code: 'S', education_code: 'HG' }),
  ]);
  assert.deepEqual(made.body.results.map((r) => r.status), ['applied', 'applied']);
  await push(bhw1, dev1, [op('resident', 'update', head, { occupation: 'Mason' }, 1)]);

  const got = await pullAll(bhw1, dev1, c0);
  assert.deepEqual([...got.households.keys()], [hh]);
  assert.deepEqual([...got.residents.keys()], [head]);
  const r = got.residents.get(head);
  assert.equal(r.occupation, 'Mason');
  assert.equal(r.row_version, 2);
  assert.equal(r.household_uuid, hh);
  assert.equal(got.households.get(hh).household_no, made.body.results[0].household_no);
  assert.ok(got.cursor > c0);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hh]);
});

test('purok scope: another worker never sees these rows, and sees only their own puroks', async () => {
  const mine = await pullAll(bhw1, dev1);
  const theirs = await pullAll(bhw2, dev2);
  for (const h of theirs.households.values()) assert.ok([2, 3].includes(h.zone_id));
  for (const uuid of mine.households.keys()) assert.ok(!theirs.households.has(uuid));
  for (const uuid of mine.residents.keys()) assert.ok(!theirs.residents.has(uuid));
  assert.ok(theirs.households.size >= 1);
});

test('deactivations and restores come through with their reason', async () => {
  const hh = (await query('SELECT uuid::text AS uuid FROM households WHERE zone_id = 1 AND is_active ORDER BY id LIMIT 1')).rows[0].uuid;
  const uuid = randomUUID();
  await push(bhw1, dev1, [op('resident', 'create', uuid, { household_uuid: hh, last_name: tag, first_name: 'Off', relation_to_head: 'OTHER', relation_other: 'Boarder', birth_date: '1985-05-05', sex: 'M', civil_status_code: 'S', education_code: 'HG' })]);
  const { cursor } = await pullAll(bhw1, dev1);
  await push(bhw1, dev1, [op('resident', 'deactivate', uuid, { reason: 'Moved away' })]);
  const off = await pullAll(bhw1, dev1, cursor);
  assert.equal(off.residents.get(uuid).is_active, false);
  assert.equal(off.residents.get(uuid).deactivation_reason, 'Moved away');
  await push(bhw1, dev1, [op('resident', 'restore', uuid)]);
  const on = await pullAll(bhw1, dev1, off.cursor);
  assert.equal(on.residents.get(uuid).is_active, true);
  assert.equal(on.residents.get(uuid).deactivation_reason, null);
});

test('a medical condition change brings the resident back with the new conditions', async () => {
  const hh = (await query('SELECT uuid::text AS uuid FROM households WHERE zone_id = 1 AND is_active ORDER BY id LIMIT 1')).rows[0].uuid;
  const uuid = randomUUID();
  await push(bhw1, dev1, [op('resident', 'create', uuid, { household_uuid: hh, last_name: tag, first_name: 'Cond', relation_to_head: 'OTHER', relation_other: 'Boarder', birth_date: '1986-06-06', sex: 'M', civil_status_code: 'S', education_code: 'HG' })]);
  const { cursor } = await pullAll(bhw1, dev1);
  await push(bhw1, dev1, [op('resident', 'update', uuid, { medical_conditions: [{ condition_code: 'HPN' }, { condition_code: 'DM' }] }, 1)]);
  const got = await pullAll(bhw1, dev1, cursor);
  assert.deepEqual(got.residents.get(uuid).medical_conditions.map((c) => c.condition_code), ['DM', 'HPN']);
});

test('pull does not write sync_ops or change the data', async () => {
  const before = (await query('SELECT (SELECT count(*) FROM sync_ops)::int AS ops, (SELECT count(*) FROM change_log)::int AS log')).rows[0];
  await pullAll(bhw1, dev1);
  const after1 = (await query('SELECT (SELECT count(*) FROM sync_ops)::int AS ops, (SELECT count(*) FROM change_log)::int AS log')).rows[0];
  assert.deepEqual(after1, before);
});
