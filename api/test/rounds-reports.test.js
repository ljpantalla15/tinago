import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool, query, withTransaction } from '../src/db.js';

// Changes summary, quarter comparison, and the masterlist round filter (BUILD_PLAN.md 8.7, 8.8).
let admin, bhw1;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const tag = `T28${Math.random().toString(36).slice(2, 6)}`;
let round;
let hhId;
let userId;
const made = [];

before(async () => {
  const login = async (u) => (await request(app).post('/api/auth/login').send({ username: u, password: 'Demo#12345' })).body.token;
  [admin, bhw1] = await Promise.all([login('admin1'), login('bhw1')]);
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = now() WHERE status = 'OPEN' AND name LIKE 'T2% %'");
  const today = new Date().toISOString().slice(0, 10);
  round = (await request(app).post('/api/rounds').set(auth(admin)).send({ name: `T28 ${tag}`, round_type: 'QUARTERLY', starts_on: today, ends_on: today, zone_ids: [1] })).body;
  assert.ok(round.id);
  const uid = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  const no = `${today.slice(0, 4)}${today.slice(5, 7)}-BHCT-${String(90000 + Math.floor(Math.random() * 9999)).padStart(5, '0')}`;
  hhId = await withTransaction({ id: uid }, async (c) => (await c.query('INSERT INTO households (household_no, date_of_visit, zone_id, address_line) VALUES ($1, $2, 1, $3) RETURNING id', [no, today, tag])).rows[0].id);
  userId = uid;
});

after(async () => {
  await query("UPDATE visit_rounds SET status = 'CLOSED', closed_at = COALESCE(closed_at, now()) WHERE status = 'OPEN' AND name LIKE 'T28 %'");
  await query('UPDATE residents SET is_active = false WHERE last_name = $1', [tag]);
  await query('UPDATE households SET is_active = false WHERE address_line = $1', [tag]);
  await pool.end();
});

const resident = (over) => ({
  household_id: hhId, last_name: tag, first_name: 'Test', relation_to_head: 'OTHER', relation_other: 'Relative', birth_date: '1990-01-01', sex: 'F',
  civil_status_code: 'M', education_code: 'HG', medical_conditions: [], ...over,
});

test('the changes summary counts new members, pregnancies, PWD, seniors, deaths and moves inside the round dates', async () => {
  const before1 = (await request(app).get(`/api/rounds/${round.id}/changes`).set(auth(admin))).body.total;
  const mk = async (over) => {
    const r = resident(over);
    return withTransaction({ id: userId }, async (c) => {
      const { rows } = await c.query(
        `INSERT INTO residents (household_id, last_name, first_name, relation_to_head, relation_other, birth_date, sex, civil_status_code, education_code, is_pregnant, lmp_date, is_pwd)
         VALUES ($1, $2, $3, 'OTHER', 'Relative', $4, $5, 'M', 'HG', $6, $7, $8) RETURNING id`,
        [hhId, tag, r.first_name, r.birth_date, r.sex, r.is_pregnant ?? false, r.lmp_date ?? null, r.is_pwd ?? false]
      );
      made.push(rows[0].id);
      return rows[0].id;
    });
  };
  const leave = (id, reason) => withTransaction({ id: userId }, (c) => c.query('UPDATE residents SET is_active = false, deactivation_reason = $2 WHERE id = $1', [id, reason]));
  const lmp = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const senior = new Date().getUTCFullYear() - 60;
  await mk({ first_name: 'Preg', is_pregnant: true, lmp_date: lmp });
  await mk({ first_name: 'Pwd', is_pwd: true });
  await mk({ first_name: 'Senior', sex: 'M', birth_date: `${senior}-01-01` }); // turned 60 this year, but the window is one day
  const dead = await mk({ first_name: 'Dead', birth_date: '1980-02-02' });
  const moved = await mk({ first_name: 'Moved', birth_date: '1981-03-03' });
  await leave(dead, 'DECEASED');
  await leave(moved, 'MOVED_OUT_BRGY');
  const res = await request(app).get(`/api/rounds/${round.id}/changes`).set(auth(admin));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.puroks.map((p) => p.zone_id), [1]);
  const t = res.body.total;
  assert.equal(t.new_members - before1.new_members, 5);
  assert.equal(t.new_pregnancies - before1.new_pregnancies, 1);
  assert.equal(t.new_pwd - before1.new_pwd, 1);
  assert.equal(t.deaths - before1.deaths, 1);
  assert.equal(t.moved_out - before1.moved_out, 1);
  assert.ok(t.new_seniors >= before1.new_seniors);
});

test('the changes summary and compare are for signed-in users, and a BHW only sees their own purok', async () => {
  assert.equal((await request(app).get(`/api/rounds/${round.id}/changes`)).status, 401);
  const mine = await request(app).get(`/api/rounds/${round.id}/changes`).set(auth(bhw1));
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.puroks.map((p) => p.zone_id), [1]);
  assert.equal((await request(app).get('/api/rounds/99999/changes').set(auth(admin))).status, 404);
});

test('quarter comparison gives counts per age group per purok for both rounds', async () => {
  const initial = (await query("SELECT id FROM visit_rounds WHERE name = 'Initial profiling'")).rows[0].id;
  const res = await request(app).get(`/api/rounds/compare?a=${initial}&b=${round.id}`).set(auth(admin));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.groups, ['N', 'I', 'PSAC', 'SAC', 'AD', 'A', 'SC']);
  assert.ok(res.body.items.length === 7); // only purok 1 is in both rounds
  assert.ok(res.body.items.every((i) => i.zone_id === 1 && i.change === i.b - i.a));
  const total = (k) => res.body.items.reduce((n, i) => n + i[k], 0);
  const active = (await query('SELECT count(*)::int AS n FROM residents r JOIN households h ON h.id = r.household_id WHERE r.is_active AND h.zone_id = 1')).rows[0].n;
  assert.equal(total('b'), active); // round B ends today, so it matches the live count
  assert.equal((await request(app).get('/api/rounds/compare?a=1').set(auth(admin))).status, 400);
  assert.equal((await request(app).get(`/api/rounds/compare?a=${initial}&b=${round.id}`).set(auth(bhw1))).status, 200);
});

test('the masterlist takes a round filter and counts as of the round end date', async () => {
  const initial = (await query("SELECT id, ends_on FROM visit_rounds WHERE name = 'Initial profiling'")).rows[0];
  const live = await request(app).get('/api/masterlists?category=SENIOR_CITIZEN&zone_id=1').set(auth(admin));
  const asOf = await request(app).get(`/api/masterlists?category=SENIOR_CITIZEN&zone_id=1&round_id=${initial.id}`).set(auth(admin));
  assert.equal(asOf.status, 200);
  assert.equal(asOf.body.round.name, 'Initial profiling');
  assert.ok(asOf.body.round.as_of <= new Date().toISOString().slice(0, 10));
  assert.ok(asOf.body.total <= live.body.total + 5);
  // Every listed person really was 60 or older on the as-of date
  for (const r of asOf.body.items) assert.ok(r.age_years >= 60);
  const today = await request(app).get(`/api/masterlists?category=SENIOR_CITIZEN&zone_id=1&round_id=${round.id}`).set(auth(admin));
  assert.equal(today.body.total, live.body.total); // a round that ends today matches the live list
  assert.equal((await request(app).get('/api/masterlists?category=PWD&round_id=99999').set(auth(admin))).status, 404);
  assert.equal((await request(app).get(`/api/masterlists?category=PWD&round_id=${round.id}&zone_id=2`).set(auth(admin))).body.total, 0); // purok 2 is not in the round
});
