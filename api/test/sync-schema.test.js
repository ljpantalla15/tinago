import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool, query, withTransaction } from '../src/db.js';

let bhw1Token;
before(async () => {
  bhw1Token = (await request(app).post('/api/auth/login').send({ username: 'bhw1', password: 'Demo#12345' })).body.token;
});
after(async () => { await pool.end(); });

const cols = async (table) => (await query(
  "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = $1", [table],
)).rows.reduce((m, r) => ({ ...m, [r.column_name]: r }), {});

test('households and residents have uuid, row_version, and last_device_id', async () => {
  for (const table of ['households', 'residents']) {
    const c = await cols(table);
    assert.equal(c.uuid.data_type, 'uuid');
    assert.equal(c.uuid.is_nullable, 'NO');
    assert.equal(c.row_version.data_type, 'integer');
    assert.equal(c.row_version.is_nullable, 'NO');
    assert.match(c.row_version.column_default, /1/);
    assert.equal(c.last_device_id.data_type, 'text');
  }
});

test('existing rows got a unique uuid and row_version 1 or more', async () => {
  const { rows } = await query('SELECT count(*)::int AS n, count(DISTINCT uuid)::int AS u, min(row_version)::int AS v FROM residents');
  assert.equal(rows[0].n, rows[0].u);
  assert.ok(rows[0].v >= 1);
});

test('a resident update bumps row_version by one and keeps the uuid', async () => {
  const before1 = (await query("SELECT id, uuid::text AS uuid, row_version FROM residents WHERE is_active ORDER BY id LIMIT 1")).rows[0];
  const user = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  await withTransaction({ id: user }, (c) => c.query('UPDATE residents SET occupation = occupation WHERE id = $1', [before1.id]));
  const after1 = (await query('SELECT uuid::text AS uuid, row_version FROM residents WHERE id = $1', [before1.id])).rows[0];
  assert.equal(after1.uuid, before1.uuid);
  assert.equal(after1.row_version, before1.row_version + 1);
});

test('a PATCH through the API bumps row_version and the history hides the bookkeeping fields', async () => {
  const r = (await query("SELECT r.id, r.row_version FROM residents r JOIN households h ON h.id = r.household_id WHERE r.is_active AND h.zone_id = 1 ORDER BY r.id LIMIT 1")).rows[0];
  const res = await request(app).patch(`/api/residents/${r.id}`).set('Authorization', `Bearer ${bhw1Token}`).send({ occupation: `Sync test ${Date.now()}` });
  assert.equal(res.status, 200);
  const v = (await query('SELECT row_version FROM residents WHERE id = $1', [r.id])).rows[0].row_version;
  assert.equal(v, r.row_version + 1);
  const hist = await request(app).get(`/api/residents/${r.id}/history`).set('Authorization', `Bearer ${bhw1Token}`);
  const fields = hist.body.items.flatMap((i) => i.changed_fields);
  assert.ok(fields.includes('occupation'));
  assert.ok(!fields.includes('row_version') && !fields.includes('last_device_id'));
});

test('uuid is unique on residents', async () => {
  const dup = (await query('SELECT uuid::text AS uuid FROM residents LIMIT 1')).rows[0].uuid;
  await assert.rejects(
    query("INSERT INTO residents (uuid, household_id, last_name, first_name, relation_to_head, birth_date, sex, civil_status_code, education_code) SELECT $1, household_id, 'Dup', 'Uuid', 'SON', '1990-01-01', 'M', 'S', 'N' FROM residents LIMIT 1", [dup]),
    /uuid|duplicate key/,
  );
});

test('devices: columns, no delete, revoke by update', async () => {
  const c = await cols('devices');
  for (const k of ['id', 'user_id', 'label', 'last_seen_at', 'revoked_at']) assert.ok(c[k], `devices.${k}`);
  const user = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  const id = randomUUID();
  await query('INSERT INTO devices (id, user_id, label) VALUES ($1, $2, $3)', [id, user, 'Test phone']);
  await query('UPDATE devices SET revoked_at = now() WHERE id = $1', [id]);
  assert.ok((await query('SELECT revoked_at FROM devices WHERE id = $1', [id])).rows[0].revoked_at);
  await assert.rejects(query('DELETE FROM devices WHERE id = $1', [id]), /permission denied/);
});

test('sync_ops: op_id is the key, a replay is refused, and rows are append-only', async () => {
  const user = (await query("SELECT id FROM users WHERE username = 'bhw1'")).rows[0].id;
  const op = randomUUID();
  await query('INSERT INTO sync_ops (op_id, user_id, result) VALUES ($1, $2, $3)', [op, user, { status: 'applied' }]);
  const row = (await query('SELECT result, received_at FROM sync_ops WHERE op_id = $1', [op])).rows[0];
  assert.deepEqual(row.result, { status: 'applied' });
  assert.ok(row.received_at);
  await assert.rejects(query('INSERT INTO sync_ops (op_id, user_id, result) VALUES ($1, $2, $3)', [op, user, {}]), /duplicate key/);
  await assert.rejects(query('UPDATE sync_ops SET result = $2 WHERE op_id = $1', [op, {}]), /permission denied/);
  await assert.rejects(query('DELETE FROM sync_ops WHERE op_id = $1', [op]), /permission denied/);
});
