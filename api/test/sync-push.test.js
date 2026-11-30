import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';

let bhw1, bhw2, admin, dev1, dev2;
const tag = `Syn${Math.random().toString(36).slice(2, 7)}`;
const hhUuid = randomUUID();
const headUuid = randomUUID();
const auth = (t) => ({ Authorization: `Bearer ${t}` });

const push = (token, device, ops) => request(app).post('/api/sync/push').set(auth(token)).send({ device_id: device, ops });
const op = (entity, action, uuid, payload = {}, base_version) => ({ op_id: randomUUID(), entity, action, uuid, payload, ...(base_version ? { base_version } : {}) });
const resident = (over = {}) => ({
  household_uuid: hhUuid, last_name: tag, first_name: 'Maria', relation_to_head: 'HEAD', birth_date: '1990-05-05', sex: 'F',
  civil_status_code: 'M', education_code: 'HG', ...over,
});
const row = async (table, uuid) => (await query(`SELECT * FROM ${table} WHERE uuid = $1`, [uuid])).rows[0];

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [bhw1, bhw2, admin] = await Promise.all([login('bhw1'), login('bhw2'), login('admin1')]);
  dev1 = (await request(app).post('/api/devices').set(auth(bhw1)).send({ label: 'sync test 1' })).body.id;
  dev2 = (await request(app).post('/api/devices').set(auth(bhw2)).send({ label: 'sync test 2' })).body.id;
});

after(async () => {
  // Soft deactivate everything these tests made, so the demo lists stay clean.
  await query('UPDATE residents SET is_active = false WHERE last_name = $1', [tag]);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hhUuid]);
  await pool.end();
});

test('push needs a token, the BHW role, and a registered, own, unrevoked device', async () => {
  const body = { device_id: dev1, ops: [op('household', 'create', randomUUID())] };
  assert.equal((await request(app).post('/api/sync/push').send(body)).status, 401);
  assert.equal((await request(app).post('/api/sync/push').set(auth(admin)).send(body)).status, 403);
  const unknown = await push(bhw1, randomUUID(), body.ops);
  assert.equal(unknown.status, 403);
  assert.equal(unknown.body.error.code, 'device_not_registered');
  assert.equal((await push(bhw1, dev2, body.ops)).status, 403); // dev2 belongs to bhw2
  const revoked = (await request(app).post('/api/devices').set(auth(bhw1)).send({})).body.id;
  await request(app).delete(`/api/devices/${revoked}`).set(auth(admin));
  const res = await push(bhw1, revoked, body.ops);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'device_revoked');
  assert.equal((await request(app).post('/api/sync/push').set(auth(bhw1)).send({ device_id: dev1, ops: [] })).status, 400);
});

test('applied: a household gets a real number, then its head, and both carry the device', async () => {
  const res = await push(bhw1, dev1, [
    op('household', 'create', hhUuid, { zone_id: 1, date_of_visit: '2026-11-01', address_line: 'Sync St.', water_source_code: 'LV3', toilet_facility_code: 'P' }),
    op('resident', 'create', headUuid, resident()),
  ]);
  assert.equal(res.status, 200);
  const [h, r] = res.body.results;
  assert.equal(h.status, 'applied');
  assert.match(h.household_no, /^202611-BHCT-\d{5}$/);
  assert.equal(r.status, 'applied');
  assert.equal(r.row_version, 1);
  const hr = await row('households', hhUuid);
  assert.equal(hr.household_no, h.household_no);
  assert.equal(hr.last_device_id, dev1);
  assert.equal((await row('residents', headUuid)).last_device_id, dev1);
  // the audit trigger stamped the user
  const log = (await query("SELECT changed_by FROM change_log WHERE table_name = 'residents' AND action = 'CREATE' AND record_id = $1", [(await row('residents', headUuid)).id])).rows[0];
  assert.equal(String(log.changed_by), String((await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id));
});

test('household numbers count up within the month', async () => {
  const other = randomUUID();
  const res = await push(bhw1, dev1, [op('household', 'create', other, { zone_id: 1, date_of_visit: '2026-11-02' })]);
  const first = (await row('households', hhUuid)).household_no;
  assert.equal(Number(res.body.results[0].household_no.slice(-5)), Number(first.slice(-5)) + 1);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [other]);
});

test('duplicate_op: a replayed push returns the stored results and changes nothing', async () => {
  const uuid = randomUUID();
  const ops = [op('resident', 'create', uuid, resident({ first_name: 'Replay', relation_to_head: 'DAUGHTER', birth_date: '1992-02-02' }))];
  const first = await push(bhw1, dev1, ops);
  assert.equal(first.body.results[0].status, 'applied');
  const again = await push(bhw1, dev1, ops);
  assert.equal(again.body.results[0].status, 'duplicate_op');
  assert.equal(again.body.results[0].result.status, 'applied');
  assert.equal((await query('SELECT count(*)::int AS n FROM residents WHERE uuid = $1', [uuid])).rows[0].n, 1);
  assert.equal((await query('SELECT count(*)::int AS n FROM sync_ops WHERE op_id = $1', [ops[0].op_id])).rows[0].n, 1);
});

test('field merge: an older base_version with different fields is merged and applied', async () => {
  const v1 = (await row('residents', headUuid)).row_version;
  const a = await push(bhw1, dev1, [op('resident', 'update', headUuid, { occupation: 'Vendor' }, v1)]);
  assert.equal(a.body.results[0].status, 'applied');
  assert.equal(a.body.results[0].row_version, v1 + 1);
  // a second phone still on the old version changes a different field
  const b = await push(bhw1, dev1, [op('resident', 'update', headUuid, { civil_status_code: 'S' }, v1)]);
  assert.equal(b.body.results[0].status, 'applied');
  assert.equal(b.body.results[0].merged, true);
  const r = await row('residents', headUuid);
  assert.equal(r.occupation, 'Vendor');
  assert.equal(r.civil_status_code, 'S');
  assert.equal(r.row_version, v1 + 2);
});

test('conflict: an older base_version changing the same field to a different value changes nothing', async () => {
  const r0 = await row('residents', headUuid);
  const res = await push(bhw1, dev1, [op('resident', 'update', headUuid, { occupation: 'Farmer', education_code: 'CG' }, 1)]);
  const out = res.body.results[0];
  assert.equal(out.status, 'conflict');
  assert.equal(out.conflicts.length, 1);
  assert.deepEqual(out.conflicts[0], { field: 'occupation', mine: 'Farmer', server: 'Vendor' });
  const r1 = await row('residents', headUuid);
  assert.equal(r1.occupation, 'Vendor');
  assert.equal(r1.education_code, r0.education_code); // the other field was not applied either
  assert.equal(r1.row_version, r0.row_version);
  // the same value is not a conflict
  const same = await push(bhw1, dev1, [op('resident', 'update', headUuid, { occupation: 'Vendor' }, 1)]);
  assert.equal(same.body.results[0].status, 'applied');
});

test('rejected: exact duplicate (name and birth date) shows the existing resident', async () => {
  const res = await push(bhw1, dev1, [op('resident', 'create', randomUUID(), resident({ relation_to_head: 'SON' }))]);
  const out = res.body.results[0];
  assert.equal(out.status, 'rejected');
  assert.equal(out.code, 'duplicate_resident');
  assert.equal(out.existing.uuid, headUuid);
  assert.ok(out.existing.household_no);
});

test('applied and flagged: a fuzzy duplicate is saved with a review flag', async () => {
  const res = await push(bhw1, dev1, [op('resident', 'create', randomUUID(), resident({ first_name: 'Marai', relation_to_head: 'SON' }))]);
  const out = res.body.results[0];
  assert.equal(out.status, 'applied');
  assert.ok(out.possible_duplicates.length >= 1);
});

test('rejected: a second household head', async () => {
  const res = await push(bhw1, dev1, [op('resident', 'create', randomUUID(), resident({ first_name: 'Another', birth_date: '1991-01-01' }))]);
  assert.equal(res.body.results[0].status, 'rejected');
  assert.equal(res.body.results[0].code, 'second_head');
  assert.equal(res.body.results[0].field, 'relation_to_head');
});

test('rejected: wrong purok for create and update', async () => {
  const mk = await push(bhw2, dev2, [op('household', 'create', randomUUID(), { zone_id: 1, date_of_visit: '2026-11-03' })]);
  assert.equal(mk.body.results[0].code, 'purok_not_assigned');
  const mem = await push(bhw2, dev2, [op('resident', 'create', randomUUID(), resident({ first_name: 'Intruder' }))]);
  assert.equal(mem.body.results[0].code, 'purok_not_assigned');
  const upd = await push(bhw2, dev2, [op('resident', 'update', headUuid, { occupation: 'Hacker' }, 1)]);
  assert.equal(upd.body.results[0].code, 'purok_not_assigned');
  assert.notEqual((await row('residents', headUuid)).occupation, 'Hacker');
});

test('rejected: invalid fields come back as issues, and bad updates are refused', async () => {
  const bad = await push(bhw1, dev1, [op('resident', 'create', randomUUID(), resident({ first_name: 'Bad', sex: 'M', is_pregnant: true, relation_to_head: 'SON', birth_date: '1993-03-03' }))]);
  assert.equal(bad.body.results[0].code, 'validation_failed');
  assert.ok(bad.body.results[0].issues.some((i) => i.field === 'is_pregnant'));
  const noBase = await push(bhw1, dev1, [op('resident', 'update', headUuid, { occupation: 'X' })]);
  assert.equal(noBase.body.results[0].field, 'base_version');
  const unknown = await push(bhw1, dev1, [op('resident', 'update', headUuid, { password_hash: 'x' }, 1)]);
  assert.equal(unknown.body.results[0].code, 'validation_failed');
  const missing = await push(bhw1, dev1, [op('resident', 'update', randomUUID(), { occupation: 'X' }, 1)]);
  assert.equal(missing.body.results[0].code, 'not_found');
});

test('medical conditions merge as one field and conflict when both sides changed them', async () => {
  const v = (await row('residents', headUuid)).row_version;
  const a = await push(bhw1, dev1, [op('resident', 'update', headUuid, { medical_conditions: [{ condition_code: 'HPN' }] }, v)]);
  assert.equal(a.body.results[0].status, 'applied');
  const b = await push(bhw1, dev1, [op('resident', 'update', headUuid, { medical_conditions: [{ condition_code: 'DM' }] }, v)]);
  assert.equal(b.body.results[0].status, 'conflict');
  assert.equal(b.body.results[0].conflicts[0].field, 'medical_conditions');
  const conds = (await query('SELECT condition_code FROM resident_medical_conditions WHERE resident_id = $1', [(await row('residents', headUuid)).id])).rows;
  assert.deepEqual(conds.map((c) => c.condition_code), ['HPN']);
});

test('deactivate needs a reason, then restore brings the resident back', async () => {
  const uuid = randomUUID();
  await push(bhw1, dev1, [op('resident', 'create', uuid, resident({ first_name: 'Toggle', relation_to_head: 'SON', birth_date: '1994-04-04' }))]);
  const noReason = await push(bhw1, dev1, [op('resident', 'deactivate', uuid, {})]);
  assert.equal(noReason.body.results[0].field, 'reason');
  const off = await push(bhw1, dev1, [op('resident', 'deactivate', uuid, { reason: 'Moved away' })]);
  assert.equal(off.body.results[0].status, 'applied');
  const r = await row('residents', uuid);
  assert.equal(r.is_active, false);
  assert.equal(r.deactivation_reason, 'Moved away');
  const on = await push(bhw1, dev1, [op('resident', 'restore', uuid)]);
  assert.equal(on.body.results[0].status, 'applied');
  assert.equal((await row('residents', uuid)).is_active, true);
});

test('a batch is processed in order and one failed op does not stop the next', async () => {
  const res = await push(bhw1, dev1, [
    op('resident', 'update', randomUUID(), { occupation: 'X' }, 1),
    op('resident', 'update', headUuid, { occupation: 'Vendor' }, (await row('residents', headUuid)).row_version),
  ]);
  assert.deepEqual(res.body.results.map((r) => r.status), ['rejected', 'applied']);
});
