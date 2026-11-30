import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query, withTransaction } from '../src/db.js';

// Privacy notice date and the request log (BUILD_PLAN.md 13.5).
let bhw1, bhw2, admin, userId, hhId;
const tag = `Req${Math.random().toString(36).slice(2, 6)}`;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const ask = (token, body) => request(app).post('/api/requests').set(auth(token)).send(body);
const made = [];

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [bhw1, bhw2, admin] = await Promise.all([login('bhw1'), login('bhw2'), login('admin1')]);
  userId = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  const today = new Date().toISOString().slice(0, 10);
  const no = `${today.slice(0, 4)}${today.slice(5, 7)}-BHCT-${String(80000 + Math.floor(Math.random() * 9999))}`;
  hhId = await withTransaction({ id: userId }, async (c) => (await c.query('INSERT INTO households (household_no, date_of_visit, zone_id, address_line, notice_given_on) VALUES ($1, $2, 1, $3, $2) RETURNING id', [no, today, tag])).rows[0].id);
});
after(async () => {
  await query('UPDATE residents SET is_active = false WHERE last_name = $1', [tag]);
  await query('UPDATE households SET is_active = false WHERE address_line = $1', [tag]);
  await pool.end();
});

const newResident = async (first) => withTransaction({ id: userId }, async (c) => (await c.query(
  "INSERT INTO residents (household_id, last_name, first_name, relation_to_head, relation_other, birth_date, sex, civil_status_code, education_code) VALUES ($1, $2, $3, 'OTHER', 'Relative', '1990-01-01', 'F', 'M', 'HG') RETURNING id, uuid", [hhId, tag, first])).rows[0]);

test('the household keeps the date the notice was given, and pull and detail carry it', async () => {
  const row = (await query('SELECT notice_given_on::text AS d FROM households WHERE id = $1', [hhId])).rows[0];
  assert.match(row.d, /^\d{4}-\d{2}-\d{2}$/);
  const detail = await request(app).get(`/api/households/${hhId}`).set(auth(bhw1));
  assert.equal(detail.body.notice_given_on, row.d);
  await assert.rejects(query("UPDATE households SET notice_given_on = CURRENT_DATE + 3 WHERE id = $1", [hhId]), /households_notice_not_future/);
});

test('a BHW logs an access request, and it stays open until they record what was done', async () => {
  const r = await newResident('Acc');
  made.push(r.id);
  assert.equal((await ask(bhw1, { resident_uuid: r.uuid, kind: 'ACCESS' })).status, 400); // who is asking
  const res = await ask(bhw1, { resident_uuid: r.uuid, kind: 'ACCESS', requester_name: 'Acc Relative', details: 'Wants a copy of the household form' });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'OPEN');
  assert.equal(res.body.resident.last_name, tag);
  assert.equal((await query('SELECT is_active FROM residents WHERE id = $1', [r.id])).rows[0].is_active, true);
  const done = await request(app).patch(`/api/requests/${res.body.uuid}`).set(auth(bhw1)).send({ outcome: 'Printed the form and gave it to the resident.' });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'DONE');
  assert.ok(done.body.handled_at);
  assert.equal((await request(app).patch(`/api/requests/${res.body.uuid}`).set(auth(bhw1)).send({ outcome: 'again' })).body.error.code, 'already_done');
  assert.equal((await request(app).patch(`/api/requests/${res.body.uuid}`).set(auth(bhw1)).send({})).status, 400);
});

test('a removal request deactivates the resident with the reason "Data subject request" and deletes nothing', async () => {
  const r = await newResident('Rem');
  const res = await ask(bhw1, { resident_uuid: r.uuid, kind: 'REMOVE', requester_name: 'Rem Self' });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'DONE');
  const row = (await query('SELECT is_active, deactivation_reason, deactivated_at FROM residents WHERE id = $1', [r.id])).rows[0];
  assert.equal(row.is_active, false);
  assert.equal(row.deactivation_reason, 'Data subject request');
  assert.ok(row.deactivated_at);
  assert.equal((await query('SELECT count(*)::int AS n FROM residents WHERE id = $1', [r.id])).rows[0].n, 1);
  const log = (await query("SELECT count(*)::int AS n FROM change_log WHERE table_name = 'residents' AND record_id = $1 AND action = 'DEACTIVATE'", [r.id])).rows[0].n;
  assert.equal(log, 1);
  // asking again for an inactive resident still logs the request and changes nothing else
  assert.equal((await ask(bhw1, { resident_uuid: r.uuid, kind: 'REMOVE', requester_name: 'Rem Self' })).status, 201);
});

test('the request log cannot be deleted from, and a BHW only sees requests in their own purok', async () => {
  await assert.rejects(query('DELETE FROM data_requests'), /permission denied/);
  const mine = await request(app).get('/api/requests').set(auth(bhw1));
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.length >= 2);
  const other = await request(app).get('/api/requests').set(auth(bhw2));
  assert.ok(!other.body.items.some((i) => i.resident.last_name === tag));
  const r = await newResident('Zone');
  assert.equal((await ask(bhw2, { resident_uuid: r.uuid, kind: 'ACCESS', requester_name: 'X' })).status, 404); // purok 1 is not bhw2's
  assert.equal((await ask(bhw1, { resident_uuid: randomUUID(), kind: 'ACCESS', requester_name: 'X' })).status, 404);
  assert.equal((await request(app).get('/api/requests?status=DONE').set(auth(bhw1))).body.items.every((i) => i.status === 'DONE'), true);
  assert.equal((await request(app).get('/api/requests')).status, 401);
});

test('an Admin can read the log but not write it, and the reading leaves VIEW entries', async () => {
  assert.equal((await ask(admin, { resident_uuid: randomUUID(), kind: 'ACCESS', requester_name: 'X' })).status, 403);
  const adminId = (await query("SELECT id FROM users WHERE username = 'admin1'")).rows[0].id;
  const mark = (await query('SELECT coalesce(max(id), 0)::bigint AS id FROM change_log')).rows[0].id;
  const res = await request(app).get('/api/requests').set(auth(admin));
  assert.equal(res.status, 200);
  const views = (await query("SELECT count(DISTINCT record_id)::int AS n FROM change_log WHERE action = 'VIEW' AND changed_by = $1 AND id > $2", [adminId, mark])).rows[0].n;
  assert.equal(views, new Set(res.body.items.map((i) => i.resident.id)).size);
});

test('the sync path accepts and returns the notice date', async () => {
  const dev = (await request(app).post('/api/devices').set(auth(bhw1)).send({ label: 'notice test' })).body.id;
  const hh = randomUUID();
  const today = new Date().toISOString().slice(0, 10);
  const op = { op_id: randomUUID(), entity: 'household', uuid: hh, action: 'create', payload: { zone_id: 1, date_of_visit: today, address_line: tag, notice_given_on: today } };
  const res = await request(app).post('/api/sync/push').set(auth(bhw1)).send({ device_id: dev, ops: [op] });
  assert.equal(res.body.results[0].status, 'applied');
  assert.equal((await query('SELECT notice_given_on::text AS d FROM households WHERE uuid = $1', [hh])).rows[0].d, today);
  const bad = await request(app).post('/api/sync/push').set(auth(bhw1)).send({ device_id: dev, ops: [{ ...op, op_id: randomUUID(), uuid: randomUUID(), payload: { ...op.payload, notice_given_on: '2999-01-01' } }] });
  assert.equal(bad.body.results[0].status, 'rejected');
});
