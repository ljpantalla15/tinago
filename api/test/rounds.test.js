import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool, query, withTransaction } from '../src/db.js';

let admin, bhw1;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const tag = `T24 ${Date.now()}`;
const madeRounds = [];

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [admin, bhw1] = await Promise.all([login('admin1'), login('bhw1')]);
  // A past test run may have left an open round; close it so these tests start clean.
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = now() WHERE status = 'OPEN' AND name LIKE 'T24 %'");
});
after(async () => {
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = COALESCE(closed_at, now()) WHERE status = 'OPEN' AND name LIKE 'T24 %'");
  await pool.end();
});

const open = (body, token = admin) => request(app).post('/api/rounds').set(auth(token)).send({ round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', zone_ids: [1], ...body });

test('migration: every household has one visit under the closed round "Initial profiling"', async () => {
  const r = (await query("SELECT * FROM visit_rounds WHERE name = 'Initial profiling'")).rows[0];
  assert.equal(r.status, 'CLOSED');
  const c = (await query('SELECT (SELECT count(*) FROM households WHERE created_at <= $2)::int AS h, count(*)::int AS v, count(snapshot)::int AS s FROM household_visits WHERE round_id = $1', [r.id, r.created_at])).rows[0];
  assert.equal(c.v, c.h);
  assert.equal(c.s, c.h);
  const bad = (await query('SELECT count(*)::int AS n FROM household_visits v JOIN households h ON h.id = v.household_id WHERE v.round_id = $1 AND v.date_of_visit > h.date_of_visit', [r.id])).rows[0].n;
  assert.equal(bad, 0);
});

test('the snapshot holds the household and its active members', async () => {
  const v = (await query("SELECT v.snapshot, h.household_no, (SELECT count(*) FROM residents x WHERE x.household_id = h.id AND x.is_active)::int AS n FROM household_visits v JOIN households h ON h.id = v.household_id JOIN visit_rounds r ON r.id = v.round_id WHERE r.name = 'Initial profiling' ORDER BY h.id LIMIT 1")).rows[0];
  assert.equal(v.snapshot.household.household_no, v.household_no);
  assert.ok(Array.isArray(v.snapshot.members));
  assert.ok(v.snapshot.members.length >= 1 && v.snapshot.members.length <= v.n + 50);
});

test('Admin opens a round, a BHW cannot, and the body is checked', async () => {
  assert.equal((await open({ name: `${tag} a`, zone_ids: [1] }, bhw1)).status, 403);
  assert.equal((await open({ name: '' })).status, 400);
  assert.equal((await open({ name: tag, ends_on: '2026-12-31' })).status, 400);
  assert.equal((await open({ name: tag, zone_ids: [999] })).status, 400);
  const res = await open({ name: `${tag} Q1`, zone_ids: [1, 3] });
  assert.equal(res.status, 201);
  madeRounds.push(res.body.id);
  assert.equal(res.body.status, 'OPEN');
  assert.deepEqual(res.body.zone_ids, [1, 3]);
  assert.equal(res.body.starts_on, '2027-01-01');
});

test('one open round per purok: a second round on the same purok is refused, another purok is fine', async () => {
  const clash = await open({ name: `${tag} clash`, zone_ids: [2, 3] });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.error.code, 'round_conflict');
  const ok = await open({ name: `${tag} Q1 purok 2`, zone_ids: [2] });
  assert.equal(ok.status, 201);
  madeRounds.push(ok.body.id);
});

test('the database refuses a second open round even without the API check', async () => {
  await assert.rejects(
    withTransaction({ id: 1 }, (c) => c.query("INSERT INTO visit_rounds (name, round_type, starts_on, ends_on, zone_ids) VALUES ($1, 'ANNUAL', '2027-01-01', '2027-12-31', '{1}')", [`${tag} direct`])),
    (e) => e.constraint === 'visit_rounds_one_open_per_zone',
  );
});

test('a BHW lists and reads only rounds that cover their purok', async () => {
  const list = await request(app).get('/api/rounds?status=OPEN').set(auth(bhw1));
  assert.equal(list.status, 200);
  assert.ok(list.body.items.every((r) => r.zone_ids.includes(1)));
  const id = madeRounds[1]; // purok 2 only, and bhw1 works in purok 1
  assert.equal((await request(app).get(`/api/rounds/${id}`).set(auth(bhw1))).status, 404);
  assert.equal((await request(app).get(`/api/rounds/${id}`).set(auth(admin))).status, 200);
  assert.equal((await request(app).get('/api/rounds')).status, 401);
});

test('a round cannot close before its end date, and closing locks its visits', async () => {
  assert.equal((await request(app).post(`/api/rounds/${madeRounds[0]}/close`).set(auth(admin))).body.error.code, 'round_not_ended');
  assert.equal((await request(app).post(`/api/rounds/${madeRounds[0]}/close`).set(auth(bhw1))).status, 403);

  await query("UPDATE visit_rounds SET ends_on = '2020-03-31', starts_on = '2020-01-01' WHERE id = $1", [madeRounds[1]]);
  const h = (await query('SELECT id FROM households WHERE zone_id = 2 AND is_active ORDER BY id LIMIT 1')).rows[0];
  await query("INSERT INTO household_visits (household_id, round_id, date_of_visit, outcome) VALUES ($1, $2, '2020-02-02', 'NOT_HOME')", [h.id, madeRounds[1]]);
  const closed = await request(app).post(`/api/rounds/${madeRounds[1]}/close`).set(auth(admin));
  assert.equal(closed.status, 200);
  assert.equal(closed.body.status, 'CLOSED');
  assert.ok(closed.body.closed_at);
  assert.equal((await request(app).post(`/api/rounds/${madeRounds[1]}/close`).set(auth(admin))).body.error.code, 'round_closed');
  await assert.rejects(query("UPDATE household_visits SET outcome = 'VISITED' WHERE round_id = $1", [madeRounds[1]]), /closed/);
  await assert.rejects(query("UPDATE visit_rounds SET name = 'x' WHERE id = $1", [madeRounds[1]]), /closed/);
});

test('a visit is once per household per round, and only in a covered purok', async () => {
  const id = madeRounds[0]; // puroks 1 and 3
  const inZone = (await query('SELECT id FROM households WHERE zone_id = 1 AND is_active ORDER BY id LIMIT 1')).rows[0].id;
  const outZone = (await query('SELECT id FROM households WHERE zone_id = 2 AND is_active ORDER BY id LIMIT 1')).rows[0].id;
  await query("INSERT INTO household_visits (household_id, round_id, date_of_visit, outcome) VALUES ($1, $2, CURRENT_DATE, 'VISITED')", [inZone, id]);
  await assert.rejects(query("INSERT INTO household_visits (household_id, round_id, date_of_visit, outcome) VALUES ($1, $2, CURRENT_DATE, 'VISITED')", [inZone, id]), (e) => e.constraint === 'household_visits_once_per_round');
  await assert.rejects(query("INSERT INTO household_visits (household_id, round_id, date_of_visit, outcome) VALUES ($1, $2, CURRENT_DATE, 'VISITED')", [outZone, id]), /does not cover/);
  const last = (await query('SELECT date_of_visit::text AS d, (SELECT CURRENT_DATE::text) AS today FROM households WHERE id = $1', [inZone])).rows[0];
  assert.equal(last.d, last.today); // households.date_of_visit follows the latest visit
});

test('progress counts per purok, and a BHW sees only their own purok', async () => {
  const id = madeRounds[0];
  const hs = (await query('SELECT id FROM households WHERE zone_id = 1 AND is_active ORDER BY id')).rows;
  if (hs.length > 1) await query("INSERT INTO household_visits (household_id, round_id, date_of_visit, outcome) VALUES ($1, $2, CURRENT_DATE, 'NOT_HOME') ON CONFLICT DO NOTHING", [hs[1].id, id]);
  const res = await request(app).get(`/api/rounds/${id}/progress`).set(auth(admin));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.puroks.map((p) => p.zone_id), [1, 3]);
  assert.equal(res.body.puroks[1].households, 0);
  assert.equal(res.body.puroks[1].percent_done, 0);
  const p1 = res.body.puroks[0];
  assert.equal(p1.households, hs.length);
  assert.equal(p1.visited, 1);
  assert.equal(p1.not_home, hs.length > 1 ? 1 : 0);
  assert.equal(p1.to_visit, hs.length - 1 - p1.not_home);
  assert.equal(p1.percent_done, Math.round((1 / hs.length) * 100));
  assert.equal(res.body.total.households, res.body.puroks.reduce((n, p) => n + p.households, 0));
  const mine = await request(app).get(`/api/rounds/${id}/progress`).set(auth(bhw1));
  assert.deepEqual(mine.body.puroks.map((p) => p.zone_id), [1]);
});

test('the audit trigger stamps who opened the round and logs it', async () => {
  const r = (await query('SELECT opened_by, created_by FROM visit_rounds WHERE id = $1', [madeRounds[0]])).rows[0];
  const adminId = (await query("SELECT id FROM users WHERE username = 'admin1'")).rows[0].id;
  assert.equal(String(r.opened_by), String(adminId));
  assert.equal(String(r.created_by), String(adminId));
  const log = (await query("SELECT count(*)::int AS n FROM change_log WHERE table_name = 'visit_rounds' AND record_id = $1", [madeRounds[0]])).rows[0].n;
  assert.ok(log >= 1);
});
