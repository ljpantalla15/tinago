import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';

// Two synthetic accounts. Neither is a demo login.
const A = 'test_tour_a';
const B = 'test_tour_b';
const PASSWORD = 'Tour#Phrase-12345';

const login = (username) => request(app).post('/api/auth/login').send({ username, password: PASSWORD });
const seenAt = async (username) => (await query('SELECT tour_seen_at FROM users WHERE username = $1', [username])).rows[0].tour_seen_at;

before(async () => {
  const hash = await bcrypt.hash(PASSWORD, 10);
  for (const username of [A, B]) {
    await query(
      `INSERT INTO users (username, password_hash, full_name, role, is_active)
       VALUES ($1, $2, 'Test Tour User', 'ADMIN', true)
       ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true, tour_seen_at = NULL`,
      [username, hash]
    );
  }
});

after(async () => {
  await pool.end();
});

test('PATCH /api/me/tour without a token fails (401)', async () => {
  const res = await request(app).patch('/api/me/tour');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'unauthenticated');
});

test('login reports tour_seen_at as null until the tour is seen', async () => {
  const res = await login(A);
  assert.equal(res.status, 200);
  assert.equal(res.body.user.tour_seen_at, null);
});

test('the flag is set once and the first time is kept', async () => {
  const { body } = await login(A);
  const first = await request(app).patch('/api/me/tour').set('Authorization', `Bearer ${body.token}`);
  assert.equal(first.status, 200);
  assert.ok(first.body.tour_seen_at);

  const second = await request(app).patch('/api/me/tour').set('Authorization', `Bearer ${body.token}`);
  assert.equal(second.status, 200);
  assert.equal(second.body.tour_seen_at, first.body.tour_seen_at);

  const again = await login(A);
  assert.equal(again.body.user.tour_seen_at, first.body.tour_seen_at);
});

test('a user can only set their own flag', async () => {
  const { body } = await login(A);
  // A body naming another user is ignored. The route has no id and reads only the token.
  const other = (await query('SELECT id FROM users WHERE username = $1', [B])).rows[0].id;
  const res = await request(app).patch('/api/me/tour').set('Authorization', `Bearer ${body.token}`).send({ id: other, user_id: other });
  assert.equal(res.status, 200);
  assert.equal(await seenAt(B), null);
});
