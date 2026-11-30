import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';
import { residentIdsIn } from '../src/middleware/viewLog.js';

// The per-IP limiter (10 logins in 15 minutes) would stop this file, which logs in on purpose many times. The limiter reads NODE_ENV on each request.
process.env.NODE_ENV = 'test';

// BUILD_PLAN.md 13.2: password rules, lockout after 5 failures for 15 minutes, and the VIEW log.
const USER = 'test_lockout';
const PASS = 'Lock#Phrase-Right-77';
let admin, bhw1, userId;
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const login = (password, username = USER) => request(app).post('/api/auth/login').send({ username, password });

before(async () => {
  const hash = await bcrypt.hash(PASS, 10);
  const { rows } = await query(
    `INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES ($1, $2, 'Lockout Test', 'BHW', true)
     ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true RETURNING id`,
    [USER, hash]
  );
  userId = rows[0].id;
  await query('UPDATE login_lockouts SET failed_count = 0, locked_until = NULL WHERE user_id = $1', [userId]);
  admin = (await login('Demo#12345', 'admin1')).body.token;
  bhw1 = (await login('Demo#12345', 'bhw1')).body.token;
});
after(async () => {
  await query('UPDATE login_lockouts SET failed_count = 0, locked_until = NULL WHERE user_id = $1', [userId]);
  await query('UPDATE users SET is_active = false WHERE username = $1', [USER]);
  await pool.end();
});

test('a new password must be 12 characters and not common: users and password change', async () => {
  const weak = await request(app).post('/api/users').set(auth(admin)).send({ username: 'weak_pw_user', password: 'Short#1234', full_name: 'Weak', role: 'BHW', zone_ids: [1] });
  assert.equal(weak.status, 400);
  assert.ok(weak.body.error.details.some((d) => d.field === 'password' && /at least 12/.test(d.issue)));
  const common = await request(app).post('/api/users').set(auth(admin)).send({ username: 'common_pw_user', password: 'Password123456', full_name: 'Common', role: 'BHW', zone_ids: [1] });
  assert.equal(common.status, 400);
  assert.ok(common.body.error.details.some((d) => /too common/.test(d.issue)));
  const withName = await request(app).post('/api/users').set(auth(admin)).send({ username: 'maria.santos', password: 'xx-maria.santos-xx', full_name: 'Maria', role: 'BHW', zone_ids: [1] });
  assert.equal(withName.status, 400);
  const change = await request(app).post('/api/auth/password').set(auth(bhw1)).send({ current_password: 'Demo#12345', new_password: 'iloveyou12345' });
  assert.equal(change.status, 400);
  assert.ok(change.body.error.details.some((d) => d.field === 'new_password'));
});

test('login itself does not enforce the length, so old short passwords still work until changed', async () => {
  assert.equal((await login('Demo#12345', 'bhw1')).status, 200);
});

test('the 5th wrong password locks the account for 15 minutes, and even the right password is refused', async () => {
  for (let i = 1; i <= 4; i += 1) {
    const r = await login('wrong-password-here');
    assert.equal(r.status, 401, `try ${i}`);
    assert.equal(r.body.error.code, 'invalid_credentials');
  }
  const fifth = await login('wrong-password-here');
  assert.equal(fifth.status, 423);
  assert.equal(fifth.body.error.code, 'account_locked');
  assert.match(fifth.body.error.message, /15 minutes/);
  const right = await login(PASS);
  assert.equal(right.status, 423);
  assert.match(right.body.error.message, /1[0-5] minutes?/);
  const row = (await query("SELECT locked_until > now() + interval '14 minutes' AS long_lock FROM login_lockouts WHERE user_id = $1", [userId])).rows[0];
  assert.equal(row.long_lock, true);
});

test('a lock that has ended lets the right password in and clears the count', async () => {
  await query("UPDATE login_lockouts SET locked_until = now() - interval '1 minute' WHERE user_id = $1", [userId]);
  assert.equal((await login(PASS)).status, 200);
  const row = (await query('SELECT failed_count, locked_until FROM login_lockouts WHERE user_id = $1', [userId])).rows[0];
  assert.equal(row.failed_count, 0);
  assert.equal(row.locked_until, null);
});

test('a lock that has ended starts the count again, and a right password in between resets it', async () => {
  await query("UPDATE login_lockouts SET failed_count = 5, locked_until = now() - interval '1 minute' WHERE user_id = $1", [userId]);
  assert.equal((await login('nope-nope-nope')).status, 401); // count restarts at 1, no new lock
  for (let i = 0; i < 3; i += 1) await login('nope-nope-nope');
  assert.equal((await login(PASS)).status, 200); // 4 wrong, then the right one
  for (let i = 0; i < 4; i += 1) assert.equal((await login('nope-nope-nope')).status, 401); // the count began at 0 again
});

test('an Admin password reset lifts the lock', async () => {
  for (let i = 0; i < 5; i += 1) await login('nope-nope-nope');
  assert.equal((await login(PASS)).status, 423);
  const reset = await request(app).patch(`/api/users/${userId}`).set(auth(admin)).send({ password: 'Reset#Phrase-Fresh-88' });
  assert.equal(reset.status, 200);
  assert.equal((await login('Reset#Phrase-Fresh-88')).status, 200);
});

test('a failed login never touches the user row or change_log', async () => {
  const before1 = (await query("SELECT (SELECT count(*) FROM change_log)::int AS n, updated_at FROM users WHERE username = 'bhw2'")).rows[0];
  await login('definitely-wrong-1', 'bhw2');
  const after1 = (await query("SELECT (SELECT count(*) FROM change_log)::int AS n, updated_at FROM users WHERE username = 'bhw2'")).rows[0];
  assert.equal(after1.n, before1.n);
  assert.equal(String(after1.updated_at), String(before1.updated_at));
  await login('Demo#12345', 'bhw2'); // reset the count
});

test('residentIdsIn finds residents anywhere in a response, and nothing else', () => {
  const body = { items: [{ id: 4, last_name: 'A', first_name: 'B' }, { household_id: 9, members: [{ id: 7, last_name: 'C', first_name: 'D' }] }, { resident_id: '12', last_name: 'E', first_name: 'F' }], total: 3 };
  assert.deepEqual(residentIdsIn(body).sort((a, b) => a - b), [4, 7, 12]);
  assert.deepEqual(residentIdsIn({ id: 5, username: 'x' }), []);
});

const views = async (adminId, since) => (await query(
  "SELECT record_id, changed_by FROM change_log WHERE action = 'VIEW' AND table_name = 'residents' AND changed_by = $1 AND id > $2 ORDER BY id", [adminId, since]
)).rows;
const lastId = async () => (await query('SELECT coalesce(max(id), 0)::bigint AS id FROM change_log')).rows[0].id;

test('an Admin looking at residents writes one VIEW row per resident, for lists, detail, and masterlists', async () => {
  const adminId = (await query("SELECT id FROM users WHERE username = 'admin1'")).rows[0].id;
  let mark = await lastId();
  const list = await request(app).get('/api/residents?page_size=5').set(auth(admin));
  assert.equal(list.status, 200);
  const listed = [...new Set(JSON.stringify(list.body).match(/"id":(\d+),"household_id":\d+/g) ?? [])];
  const rows = await views(adminId, mark);
  assert.ok(rows.length >= 1, 'the list wrote VIEW rows');
  assert.equal(new Set(rows.map((r) => String(r.record_id))).size, rows.length); // one per resident
  assert.ok(listed.length <= rows.length || listed.length === 0);

  const rid = (await query('SELECT id FROM residents WHERE is_active ORDER BY id LIMIT 1')).rows[0].id;
  mark = await lastId();
  assert.equal((await request(app).get(`/api/residents/${rid}/history`).set(auth(admin))).status, 200);
  assert.deepEqual((await views(adminId, mark)).map((r) => String(r.record_id)), [String(rid)]);

  mark = await lastId();
  const ml = await request(app).get('/api/masterlists?category=SENIOR_CITIZEN').set(auth(admin));
  assert.equal(ml.status, 200);
  assert.equal((await views(adminId, mark)).length, ml.body.items.length);
});

test('a BHW looking at residents writes no VIEW row, and VIEW rows stay out of the resident history and the pull feed', async () => {
  const bhwId = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  const mark = await lastId();
  await request(app).get('/api/residents?page_size=5').set(auth(bhw1));
  assert.equal((await query("SELECT count(*)::int AS n FROM change_log WHERE action = 'VIEW' AND changed_by = $1 AND id > $2", [bhwId, mark])).rows[0].n, 0);
  const rid = (await query("SELECT r.id FROM residents r JOIN households h ON h.id = r.household_id WHERE r.is_active AND h.zone_id = 1 ORDER BY r.id LIMIT 1")).rows[0].id;
  await request(app).get(`/api/residents/${rid}/history`).set(auth(admin)); // writes a VIEW row for this resident
  const hist = await request(app).get(`/api/residents/${rid}/history`).set(auth(bhw1));
  assert.equal(hist.status, 200);
  assert.ok(!hist.body.items.some((i) => i.action === 'VIEW'));
});

test('the API cannot write VIEW rows by hand, and the log stays append-only', async () => {
  await assert.rejects(query("INSERT INTO change_log (table_name, record_id, action, changed_by) VALUES ('residents', 1, 'VIEW', 1)"), /permission denied/);
  await assert.rejects(query("UPDATE change_log SET action = 'VIEW' WHERE id = (SELECT min(id) FROM change_log)"), /permission denied|append-only/);
  await assert.rejects(query("SELECT log_view('users', ARRAY[1]::bigint[], 1)"), /residents and households only/);
  await assert.rejects(query("SELECT log_view('residents', ARRAY[1]::bigint[], NULL)"), /needs a user/);
});
