import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';

// Visits in the sync push, and groups of ops that land all together or not at all (BUILD_PLAN.md 8.6).
let bhw1, bhw2, admin, dev1, dev2, round;
const tag = `Vis${Math.random().toString(36).slice(2, 7)}`;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const push = (token, device, ops) => request(app).post('/api/sync/push').set(auth(token)).send({ device_id: device, ops });
const op = (entity, action, uuid, payload = {}, extra = {}) => ({ op_id: randomUUID(), entity, action, uuid, payload, ...extra });
const row = async (table, uuid) => (await query(`SELECT * FROM ${table} WHERE uuid = $1`, [uuid])).rows[0];
const today = new Date().toISOString().slice(0, 10);

const hhUuid = randomUUID();
const visit = (over = {}) => ({ household_uuid: hhUuid, round_uuid: round.uuid, date_of_visit: today, outcome: 'VISITED', attempts: 1, notice_given: true, snapshot: { household: { uuid: hhUuid }, members: [] }, ...over });
const member = (over = {}) => ({ household_uuid: hhUuid, last_name: tag, first_name: 'Rosa', relation_to_head: 'HEAD', birth_date: '1985-02-02', sex: 'F', civil_status_code: 'M', education_code: 'HG', ...over });

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [bhw1, bhw2, admin] = await Promise.all([login('bhw1'), login('bhw2'), login('admin1')]);
  dev1 = (await request(app).post('/api/devices').set(auth(bhw1)).send({ label: 'visit test 1' })).body.id;
  dev2 = (await request(app).post('/api/devices').set(auth(bhw2)).send({ label: 'visit test 2' })).body.id;
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = now() WHERE status = 'OPEN' AND name LIKE 'T25 %'");
  round = (await request(app).post('/api/rounds').set(auth(admin)).send({ name: `T25 ${tag}`, round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', zone_ids: [1] })).body;
  assert.ok(round.uuid, 'the test round was opened');
  const made = await push(bhw1, dev1, [op('household', 'create', hhUuid, { zone_id: 1, date_of_visit: '2026-11-01', address_line: 'Visit St.' })]);
  assert.equal(made.body.results[0].status, 'applied');
});

after(async () => {
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = COALESCE(closed_at, now()) WHERE status = 'OPEN' AND name LIKE 'T25 %'");
  await query('UPDATE residents SET is_active = false WHERE last_name = $1', [tag]);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hhUuid]);
  await pool.end();
});

test('a visit group lands as one: the visit and the new member apply together', async () => {
  const group = randomUUID();
  const vId = randomUUID();
  const mId = randomUUID();
  const res = await push(bhw1, dev1, [
    op('resident', 'create', mId, member(), { group_id: group }),
    op('visit', 'create', vId, visit(), { group_id: group }),
  ]);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.results.map((r) => r.status), ['applied', 'applied']);
  const v = await row('household_visits', vId);
  assert.equal(v.outcome, 'VISITED');
  assert.equal(v.notice_given, true);
  assert.equal(v.snapshot.household.uuid, hhUuid);
  assert.ok(await row('residents', mId));
});

test('a group is all or none: one refused op rolls back the others and says which one failed', async () => {
  const hh2 = randomUUID();
  await push(bhw1, dev1, [op('household', 'create', hh2, { zone_id: 1, date_of_visit: '2026-11-02' })]);
  const group = randomUUID();
  const goodMember = randomUUID();
  const badMember = randomUUID();
  const vId = randomUUID();
  const res = await push(bhw1, dev1, [
    op('resident', 'create', goodMember, member({ household_uuid: hh2, first_name: 'Lena', relation_to_head: 'HEAD' }), { group_id: group }),
    op('resident', 'create', badMember, member({ household_uuid: hh2, first_name: 'Dora', relation_to_head: 'HEAD' }), { group_id: group }), // second head
    op('visit', 'create', vId, visit({ household_uuid: hh2 }), { group_id: group }),
  ]);
  const [a, b, c] = res.body.results;
  assert.equal(b.status, 'rejected');
  assert.equal(b.code, 'second_head');
  assert.equal(a.code, 'group_rolled_back');
  assert.equal(c.code, 'group_rolled_back');
  assert.equal(a.failed_op_id, b.op_id);
  assert.equal(await row('residents', goodMember), undefined);
  assert.equal(await row('household_visits', vId), undefined);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hh2]);
});

test('a replayed group returns the stored results and changes nothing', async () => {
  const group = randomUUID();
  const ops = [op('visit', 'create', randomUUID(), visit({ household_uuid: hhUuid }), { group_id: group })];
  // The household already has a visit in this round, so this group is refused. Replaying must return the same answer.
  const first = await push(bhw1, dev1, ops);
  assert.equal(first.body.results[0].code, 'visit_exists');
  const again = await push(bhw1, dev1, ops);
  assert.equal(again.body.results[0].status, 'duplicate_op');
  assert.equal(again.body.results[0].result.code, 'visit_exists');
  const okGroup = randomUUID();
  const hh3 = randomUUID();
  await push(bhw1, dev1, [op('household', 'create', hh3, { zone_id: 1, date_of_visit: '2026-11-03' })]);
  const good = [op('visit', 'create', randomUUID(), visit({ household_uuid: hh3, outcome: 'NOT_HOME' }), { group_id: okGroup })];
  assert.equal((await push(bhw1, dev1, good)).body.results[0].status, 'applied');
  const replay = await push(bhw1, dev1, good);
  assert.equal(replay.body.results[0].status, 'duplicate_op');
  assert.equal((await query('SELECT count(*)::int AS n FROM household_visits WHERE uuid = $1', [good[0].uuid])).rows[0].n, 1);
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hh3]);
});

test('a second visit to the same household in the same round is rejected with the first one beside it', async () => {
  const res = await push(bhw1, dev1, [op('visit', 'create', randomUUID(), visit({ outcome: 'NOT_HOME' }))]);
  const r = res.body.results[0];
  assert.equal(r.status, 'rejected');
  assert.equal(r.code, 'visit_exists');
  assert.equal(r.existing.outcome, 'VISITED');
  assert.ok(r.existing.visited_by_name);
});

test('an update turns a Not home visit into Visited, and only the same worker may change it', async () => {
  const hh = randomUUID();
  await push(bhw1, dev1, [op('household', 'create', hh, { zone_id: 1, date_of_visit: '2026-11-04' })]);
  const vId = randomUUID();
  await push(bhw1, dev1, [op('visit', 'create', vId, visit({ household_uuid: hh, outcome: 'NOT_HOME' }))]);
  const upd = await push(bhw1, dev1, [op('visit', 'update', vId, { outcome: 'VISITED', attempts: 2 })]);
  assert.equal(upd.body.results[0].status, 'applied');
  const v = await row('household_visits', vId);
  assert.equal(v.outcome, 'VISITED');
  assert.equal(v.attempts, 2);
  assert.equal((await push(bhw1, dev1, [op('visit', 'update', vId, { bogus: 1 })])).body.results[0].code, 'validation_failed');
  // bhw2 works in another purok, so the purok check refuses before anything else
  assert.equal((await push(bhw2, dev2, [op('visit', 'update', vId, { outcome: 'REFUSED' })])).body.results[0].code, 'purok_not_assigned');
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hh]);
});

test('a closed round refuses a late visit, and an unknown round or purok is refused', async () => {
  const hh = randomUUID();
  await push(bhw1, dev1, [op('household', 'create', hh, { zone_id: 1, date_of_visit: '2026-11-05' })]);
  assert.equal((await push(bhw1, dev1, [op('visit', 'create', randomUUID(), visit({ household_uuid: hh, round_uuid: randomUUID() }))])).body.results[0].code, 'round_not_found');
  const closed = (await query("SELECT uuid FROM visit_rounds WHERE name = 'Initial profiling'")).rows[0].uuid;
  assert.equal((await push(bhw1, dev1, [op('visit', 'create', randomUUID(), visit({ household_uuid: hh, round_uuid: closed }))])).body.results[0].code, 'round_closed');
  assert.equal((await push(bhw2, dev2, [op('visit', 'create', randomUUID(), visit({ household_uuid: hh }))])).body.results[0].code, 'purok_not_assigned');
  await query('UPDATE households SET is_active = false WHERE uuid = $1', [hh]);
});

/** Walks the pull feed page by page, like the phone does on its first sync. */
async function pullAll(token, device) {
  const out = { rounds: [], visits: [] };
  for (let since = 0; ;) {
    const res = await request(app).get('/api/sync/pull').query({ device_id: device, since, limit: 500 }).set(auth(token));
    assert.equal(res.status, 200);
    out.rounds.push(...res.body.rounds);
    out.visits.push(...res.body.visits);
    if (!res.body.has_more) return out;
    since = res.body.cursor;
  }
}

test('pull returns the round and the visits in the BHW purok, and nothing from other puroks', async () => {
  const mine = await pullAll(bhw1, dev1);
  assert.ok(mine.rounds.some((r) => r.uuid === round.uuid && r.status === 'OPEN'));
  const v = mine.visits.find((x) => x.household_uuid === hhUuid && x.round_uuid === round.uuid);
  assert.equal(v.outcome, 'VISITED');
  assert.equal(v.notice_given, true);
  const other = await pullAll(bhw2, dev2);
  assert.ok(!other.rounds.some((r) => r.uuid === round.uuid));
  assert.ok(!other.visits.some((x) => x.round_uuid === round.uuid));
});
