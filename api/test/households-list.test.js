import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';

let bhw1Token;
let bhw2Token;
let adminToken;

before(async () => {
  const login = async (username) => (await request(app).post('/api/auth/login').send({ username, password: 'Demo#12345' })).body.token;
  bhw1Token = await login('bhw1');
  bhw2Token = await login('bhw2');
  adminToken = await login('admin1');
});

after(async () => { await pool.end(); });

const get = (url, token) => request(app).get(url).set('Authorization', `Bearer ${token}`);

test('GET /api/households needs a token', async () => {
  assert.equal((await request(app).get('/api/households')).status, 401);
});

test('BHW sees only households in assigned puroks, with head, member count, and visit date', async () => {
  const res = await get('/api/households', bhw1Token);
  assert.equal(res.status, 200);
  assert.ok(res.body.total >= 1);
  for (const h of res.body.items) {
    assert.equal(h.zone_id, 1);
    assert.equal(typeof h.household_no, 'string');
    assert.match(h.date_of_visit, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(h.member_count >= 1);
    assert.ok(h.head_name.includes(','));
  }
  const bhw2 = await get('/api/households', bhw2Token);
  assert.ok(bhw2.body.items.every((h) => [2, 3].includes(h.zone_id)));
});

test('Admin sees every purok, read only', async () => {
  const all = await get('/api/households', adminToken);
  assert.equal(all.status, 200);
  assert.ok(new Set(all.body.items.map((h) => h.zone_id)).size >= 2);
  const one = await get('/api/households?zone_id=2', adminToken);
  assert.ok(one.body.items.length > 0 && one.body.items.every((h) => h.zone_id === 2));
});

test('BHW gets 403 for a purok that is not assigned', async () => {
  const res = await get('/api/households?zone_id=2', bhw1Token);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'forbidden');
});

test('search matches a member name or the household number, and ignores other puroks', async () => {
  const byName = await get('/api/households?q=reyes', bhw1Token);
  assert.equal(byName.status, 200);
  assert.ok(byName.body.items.some((h) => h.head_name.startsWith('Reyes')));
  assert.equal((await get('/api/households?q=zzzznotaname', bhw1Token)).body.total, 0);
  const first = (await get('/api/households', bhw1Token)).body.items[0];
  const byNo = await get(`/api/households?q=${encodeURIComponent(first.household_no)}`, bhw1Token);
  assert.ok(byNo.body.items.some((h) => h.id === first.id));
  assert.equal((await get('/api/households?q=bautista', bhw1Token)).body.total, 0);
});

test('paging works and bad parameters return 400', async () => {
  const p = await get('/api/households?page=1&page_size=1', adminToken);
  assert.equal(p.body.items.length, 1);
  assert.ok(p.body.total >= 2);
  assert.equal((await get('/api/households?page=0', adminToken)).status, 400);
  assert.equal((await get('/api/households?zone_id=abc', adminToken)).status, 400);
});
