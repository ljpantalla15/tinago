import { Router } from 'express';
import { createLimiter } from '../rateLimit.js';
import { z } from 'zod';
import { residentCreateSchema, WaterSourceCodeEnum, ToiletFacilityCodeEnum } from '@bhc/shared';
import { connect, query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { AppError } from '../middleware/errorHandler.js';

export const syncRouter = Router();

const FACILITY_CODE = process.env.FACILITY_CODE || 'BHCT';

// Per-device limit on pushes, shared between copies of the API (src/rateLimit.js).
const pushLimiter = createLimiter({
  name: 'sync-push',
  windowMs: 60 * 1000,
  max: Number(process.env.SYNC_PUSH_LIMIT || 120),
  keyGenerator: (req) => String(req.body?.device_id ?? 'no-device'),
  message: 'Too many sync requests from this device. Try again in a minute.',
});

const opSchema = z.object({
  op_id: z.string().uuid(),
  entity: z.enum(['household', 'resident', 'visit']),
  uuid: z.string().uuid(),
  action: z.enum(['create', 'update', 'deactivate', 'restore']),
  payload: z.record(z.any()).default({}),
  base_version: z.number().int().min(1).optional(),
  // Ops that share a group_id are one visit: the server applies them in one transaction, all or none (BUILD_PLAN.md 8.6).
  group_id: z.string().uuid().optional(),
});
const pushSchema = z.object({
  device_id: z.string().uuid(),
  ops: z.array(opSchema).min(1).max(50),
});

// ---------------------------------------------------------------------------
// Field lists and helpers
// ---------------------------------------------------------------------------
const RESIDENT_COLS = [
  'last_name', 'first_name', 'middle_name', 'relation_to_head', 'relation_other', 'birth_date', 'sex',
  'civil_status_code', 'education_code', 'religion_code', 'religion_other', 'ethnic_group', 'occupation',
  'philhealth_id', 'philhealth_membership', 'philhealth_category', 'is_pregnant', 'lmp_date', 'uses_fp',
  'fp_method_code', 'fp_method_other', 'fp_status_code', 'is_pwd', 'disability_type_code',
];
const HOUSEHOLD_COLS = [
  'date_of_visit', 'zone_id', 'address_line', 'water_source_code', 'toilet_facility_code',
  'is_4ps_household', 'fourps_household_id', 'reviewed_by_name', 'notice_given_on',
];
// Columns that change on every write and say nothing about what a person edited.
const BOOKKEEPING = new Set(['row_version', 'last_device_id', 'updated_at', 'updated_by', 'deactivated_at', 'deactivated_by', 'uuid']);

const dateStr = (d) => {
  if (!d) return null;
  if (d instanceof Date) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return String(d).slice(0, 10);
};
const norm = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (v instanceof Date) return dateStr(v);
  return v;
};
const condKey = (list) => JSON.stringify([...(list || [])]
  .map((c) => ({ condition_code: c.condition_code, other_specify: c.other_specify || null }))
  .sort((a, b) => a.condition_code.localeCompare(b.condition_code)));

const reject = (code, message, extra = {}) => ({ status: 'rejected', code, message, ...extra });
const issuesOf = (zerr) => zerr.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));

const householdFieldsSchema = z.object({
  zone_id: z.number().int().positive(),
  date_of_visit: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(d) <= new Date(), { message: 'Date of visit cannot be in the future' }),
  address_line: z.string().max(200).nullable().optional(),
  water_source_code: WaterSourceCodeEnum.nullable().optional(),
  toilet_facility_code: ToiletFacilityCodeEnum.nullable().optional(),
  is_4ps_household: z.boolean().default(false),
  fourps_household_id: z.string().max(100).nullable().optional(),
  reviewed_by_name: z.string().max(150).nullable().optional(),
  notice_given_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(d) <= new Date(), { message: 'Notice date cannot be in the future' }).nullable().optional(),
}).refine((d) => d.is_4ps_household || !d.fourps_household_id, {
  message: 'fourps_household_id is allowed only when is_4ps_household is true', path: ['fourps_household_id'],
});

const zoneOk = (user, zoneId) => (user.zone_ids || []).includes(Number(zoneId));

async function insertDynamic(client, table, cols, values) {
  const names = Object.keys(values).filter((k) => cols.includes(k) || ['uuid', 'household_id', 'household_no', 'last_device_id'].includes(k));
  const params = names.map((k) => values[k]);
  const sql = `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`;
  return (await client.query(sql, params)).rows[0];
}

/** Fields that changed on the server after `baseVersion`, from the append-only change_log. */
async function serverChangedFields(client, table, recordId, baseVersion) {
  const tables = table === 'residents' ? ['residents', 'resident_medical_conditions'] : ['households'];
  const { rows } = await client.query(
    `SELECT table_name, changed_fields, changed_at, (new_data ->> 'row_version')::int AS v
       FROM change_log WHERE record_id = $1 AND table_name = ANY($2::text[]) ORDER BY id`,
    [recordId, tables]
  );
  const main = rows.filter((r) => r.table_name === table);
  const baseRow = [...main].reverse().find((r) => r.v === baseVersion);
  const fields = new Set();
  for (const r of main) if (r.v > baseVersion) (r.changed_fields || []).forEach((f) => fields.add(f));
  const baseAt = baseRow ? new Date(baseRow.changed_at).getTime() : 0;
  if (rows.some((r) => r.table_name === 'resident_medical_conditions' && new Date(r.changed_at).getTime() > baseAt)) fields.add('medical_conditions');
  BOOKKEEPING.forEach((f) => fields.delete(f));
  return fields;
}

async function nextHouseholdNo(client, dateOfVisit) {
  await client.query('SELECT pg_advisory_xact_lock(7001)');
  const prefix = `${dateOfVisit.slice(0, 4)}${dateOfVisit.slice(5, 7)}-${FACILITY_CODE}-`;
  const { rows } = await client.query(
    `SELECT coalesce(max(substring(household_no from '([0-9]{5})$')::int), 0) + 1 AS n FROM households WHERE household_no LIKE $1`,
    [`${prefix}%`]
  );
  return `${prefix}${String(rows[0].n).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------
// Op handlers. Each returns a result object; writes happen only after every check passes.
// ---------------------------------------------------------------------------
async function createHousehold(client, ctx, op) {
  const parsed = householdFieldsSchema.safeParse(op.payload);
  if (!parsed.success) return reject('validation_failed', 'The household has invalid fields.', { issues: issuesOf(parsed.error) });
  const data = parsed.data;
  if (!zoneOk(ctx.user, data.zone_id)) return reject('purok_not_assigned', 'This purok is not assigned to you.', { field: 'zone_id' });
  if ((await client.query('SELECT 1 FROM households WHERE uuid = $1', [op.uuid])).rows.length) {
    return reject('uuid_exists', 'A household with this id already exists.');
  }
  const household_no = await nextHouseholdNo(client, data.date_of_visit);
  const row = await insertDynamic(client, 'households', HOUSEHOLD_COLS, { ...data, uuid: op.uuid, household_no, last_device_id: ctx.deviceId });
  return { status: 'applied', id: parseInt(row.id, 10), household_no, row_version: row.row_version };
}

async function createResident(client, ctx, op) {
  const { household_uuid: householdUuid, ...rest } = op.payload;
  if (!z.string().uuid().safeParse(householdUuid).success) return reject('validation_failed', 'household_uuid is required.', { field: 'household_uuid' });
  const parsed = residentCreateSchema.safeParse(rest);
  if (!parsed.success) return reject('validation_failed', 'The resident has invalid fields.', { issues: issuesOf(parsed.error) });
  const data = parsed.data;
  const hh = (await client.query('SELECT id, zone_id, household_no, is_active FROM households WHERE uuid = $1', [householdUuid])).rows[0];
  if (!hh || !hh.is_active) return reject('household_not_found', 'The household was not found.', { field: 'household_uuid' });
  if (!zoneOk(ctx.user, hh.zone_id)) return reject('purok_not_assigned', 'This purok is not assigned to you.');
  if ((await client.query('SELECT 1 FROM residents WHERE uuid = $1', [op.uuid])).rows.length) return reject('uuid_exists', 'A resident with this id already exists.');

  if (data.relation_to_head === 'HEAD') {
    const head = await client.query("SELECT 1 FROM residents WHERE household_id = $1 AND relation_to_head = 'HEAD' AND is_active", [hh.id]);
    if (head.rows.length) return reject('second_head', 'A household can only have one head.', { field: 'relation_to_head' });
  }
  const exact = (await client.query(
    `SELECT r.uuid, r.last_name, r.first_name, r.birth_date, h.household_no
       FROM residents r JOIN households h ON h.id = r.household_id
      WHERE r.is_active AND lower(r.last_name) = lower($1) AND lower(r.first_name) = lower($2) AND r.birth_date = $3 LIMIT 1`,
    [data.last_name, data.first_name, data.birth_date]
  )).rows[0];
  if (exact) {
    return reject('duplicate_resident', 'A resident with the same name and birth date already exists.', {
      existing: { uuid: exact.uuid, name: `${exact.last_name}, ${exact.first_name}`, birth_date: dateStr(exact.birth_date), household_no: exact.household_no },
    });
  }
  const similar = (await client.query('SELECT * FROM find_possible_duplicates($1, $2, $3, NULL, 0.5)', [data.last_name, data.first_name, data.birth_date])).rows;

  const row = await insertDynamic(client, 'residents', RESIDENT_COLS, { ...data, uuid: op.uuid, household_id: hh.id, last_device_id: ctx.deviceId });
  for (const mc of data.medical_conditions || []) {
    await client.query('INSERT INTO resident_medical_conditions (resident_id, condition_code, other_specify) VALUES ($1, $2, $3)', [row.id, mc.condition_code, mc.other_specify || null]);
  }
  const result = { status: 'applied', id: parseInt(row.id, 10), row_version: row.row_version };
  if (similar.length) {
    result.possible_duplicates = similar.map((d) => ({ name: `${d.last_name}, ${d.first_name}`, household_no: d.household_no, similarity: Number(d.name_similarity) }));
  }
  return result;
}

async function updateRow(client, ctx, op) {
  const isRes = op.entity === 'resident';
  const table = isRes ? 'residents' : 'households';
  if (op.base_version == null) return reject('validation_failed', 'base_version is required for an update.', { field: 'base_version' });
  const cur = (await client.query(
    `SELECT t.*, ${isRes ? 'h.zone_id AS hh_zone' : 't.zone_id AS hh_zone'} FROM ${table} t ${isRes ? 'JOIN households h ON h.id = t.household_id' : ''} WHERE t.uuid = $1 FOR UPDATE OF t`,
    [op.uuid]
  )).rows[0];
  if (!cur) return reject('not_found', 'The record was not found.');
  if (!zoneOk(ctx.user, cur.hh_zone)) return reject('purok_not_assigned', 'This purok is not assigned to you.');
  if (!cur.is_active) return reject('inactive', 'The record is deactivated. Restore it first.');
  if (op.base_version > cur.row_version) return reject('validation_failed', 'base_version is newer than the server version.', { field: 'base_version' });

  const cols = isRes ? RESIDENT_COLS : HOUSEHOLD_COLS;
  const payload = op.payload || {};
  const unknown = Object.keys(payload).filter((k) => !cols.includes(k) && !(isRes && k === 'medical_conditions'));
  if (unknown.length || Object.keys(payload).length === 0) {
    return reject('validation_failed', unknown.length ? `Unknown fields: ${unknown.join(', ')}` : 'Nothing to update.', { field: unknown[0] });
  }
  const curConds = isRes
    ? (await client.query('SELECT condition_code, other_specify FROM resident_medical_conditions WHERE resident_id = $1', [cur.id])).rows
    : [];

  // Validate the record as it would stand after the change.
  const merged = {};
  for (const c of cols) merged[c] = Object.hasOwn(payload, c) ? payload[c] : norm(cur[c]);
  if (isRes) merged.medical_conditions = payload.medical_conditions ?? curConds;
  const check = isRes ? residentCreateSchema.safeParse(merged) : householdFieldsSchema.safeParse(merged);
  if (!check.success) return reject('validation_failed', 'The change would leave the record invalid.', { issues: issuesOf(check.error) });
  if (!isRes && Object.hasOwn(payload, 'zone_id') && !zoneOk(ctx.user, payload.zone_id)) return reject('purok_not_assigned', 'This purok is not assigned to you.', { field: 'zone_id' });

  // Conflict rules (BUILD_PLAN.md 7.7)
  const serverFields = op.base_version < cur.row_version ? await serverChangedFields(client, table, cur.id, op.base_version) : new Set();
  const valueOf = (f, from) => (f === 'medical_conditions' ? condKey(from) : norm(from));
  const conflicts = [];
  const changes = [];
  for (const f of Object.keys(payload)) {
    const mine = valueOf(f, payload[f]);
    const server = f === 'medical_conditions' ? condKey(curConds) : norm(cur[f]);
    if (mine === server || JSON.stringify(mine) === JSON.stringify(server)) continue; // already the same
    if (serverFields.has(f)) conflicts.push({ field: f, mine: payload[f], server: f === 'medical_conditions' ? curConds : norm(cur[f]) });
    else changes.push(f);
  }
  if (conflicts.length) return { status: 'conflict', conflicts, row_version: cur.row_version };

  const merged_from_older = op.base_version < cur.row_version;
  const colChanges = changes.filter((f) => f !== 'medical_conditions');
  if (changes.length === 0) return { status: 'applied', row_version: cur.row_version, merged: merged_from_older, changed_fields: [] };

  const sets = colChanges.map((f, i) => `${f} = $${i + 1}`);
  sets.push(`last_device_id = $${colChanges.length + 1}`);
  const params = [...colChanges.map((f) => (payload[f] === '' ? null : payload[f])), ctx.deviceId, cur.id];
  const upd = (await client.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING row_version`, params)).rows[0];
  if (changes.includes('medical_conditions')) {
    await client.query('DELETE FROM resident_medical_conditions WHERE resident_id = $1', [cur.id]);
    for (const mc of payload.medical_conditions) {
      await client.query('INSERT INTO resident_medical_conditions (resident_id, condition_code, other_specify) VALUES ($1, $2, $3)', [cur.id, mc.condition_code, mc.other_specify || null]);
    }
  }
  return { status: 'applied', row_version: upd.row_version, merged: merged_from_older, changed_fields: changes };
}

async function setActive(client, ctx, op) {
  const isRes = op.entity === 'resident';
  const table = isRes ? 'residents' : 'households';
  const target = op.action === 'restore';
  const cur = (await client.query(
    `SELECT t.id, t.is_active, t.row_version, ${isRes ? 'h.zone_id' : 't.zone_id'} AS hh_zone FROM ${table} t ${isRes ? 'JOIN households h ON h.id = t.household_id' : ''} WHERE t.uuid = $1 FOR UPDATE OF t`,
    [op.uuid]
  )).rows[0];
  if (!cur) return reject('not_found', 'The record was not found.');
  if (!zoneOk(ctx.user, cur.hh_zone)) return reject('purok_not_assigned', 'This purok is not assigned to you.');
  const reason = typeof op.payload?.reason === 'string' ? op.payload.reason.trim() : '';
  if (!target && !reason) return reject('validation_failed', 'A reason is required to deactivate.', { field: 'reason' });
  if (cur.is_active === target) return { status: 'applied', row_version: cur.row_version, unchanged: true };
  if (target && isRes) {
    const r = (await client.query('SELECT household_id, relation_to_head FROM residents WHERE id = $1', [cur.id])).rows[0];
    if (r.relation_to_head === 'HEAD') {
      const head = await client.query("SELECT 1 FROM residents WHERE household_id = $1 AND relation_to_head = 'HEAD' AND is_active", [r.household_id]);
      if (head.rows.length) return reject('second_head', 'The household already has an active head.', { field: 'relation_to_head' });
    }
  }
  const upd = (await client.query(
    `UPDATE ${table} SET is_active = $1, deactivation_reason = $2, last_device_id = $3 WHERE id = $4 RETURNING row_version`,
    [target, target ? null : reason, ctx.deviceId, cur.id]
  )).rows[0];
  return { status: 'applied', row_version: upd.row_version };
}

const VISIT_COLS = ['date_of_visit', 'outcome', 'attempts', 'notice_given', 'notes', 'snapshot'];
const visitFieldsSchema = z.object({
  date_of_visit: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  outcome: z.enum(['VISITED', 'NOT_HOME', 'REFUSED', 'MOVED_AWAY', 'HOUSE_VACANT']),
  attempts: z.number().int().min(1).default(1),
  notice_given: z.boolean().default(false),
  notes: z.string().max(1000).nullable().optional(),
  snapshot: z.record(z.any()).nullable().optional(),
});

async function createVisit(client, ctx, op) {
  const { household_uuid: householdUuid, round_uuid: roundUuid, ...rest } = op.payload;
  if (!z.string().uuid().safeParse(householdUuid).success) return reject('validation_failed', 'household_uuid is required.', { field: 'household_uuid' });
  if (!z.string().uuid().safeParse(roundUuid).success) return reject('validation_failed', 'round_uuid is required.', { field: 'round_uuid' });
  const parsed = visitFieldsSchema.safeParse(rest);
  if (!parsed.success) return reject('validation_failed', 'The visit has invalid fields.', { issues: issuesOf(parsed.error) });
  const data = parsed.data;
  const hh = (await client.query('SELECT id, zone_id, is_active FROM households WHERE uuid = $1', [householdUuid])).rows[0];
  if (!hh || !hh.is_active) return reject('household_not_found', 'The household was not found.', { field: 'household_uuid' });
  if (!zoneOk(ctx.user, hh.zone_id)) return reject('purok_not_assigned', 'This purok is not assigned to you.');
  const round = (await client.query('SELECT id, status, zone_ids, name FROM visit_rounds WHERE uuid = $1', [roundUuid])).rows[0];
  if (!round) return reject('round_not_found', 'The round was not found.', { field: 'round_uuid' });
  if (round.status !== 'OPEN') return reject('round_closed', `The round "${round.name}" is closed. Late visits go to the next round.`);
  if (!round.zone_ids.map(Number).includes(Number(hh.zone_id))) return reject('purok_not_in_round', 'This purok is not part of the round.');
  if ((await client.query('SELECT 1 FROM household_visits WHERE uuid = $1', [op.uuid])).rows.length) return reject('uuid_exists', 'A visit with this id already exists.');
  // Two BHWs visiting the same household in the same round: the second one lands in Needs attention with both versions.
  const other = (await client.query(
    `SELECT v.uuid, v.outcome, v.date_of_visit, v.attempts, u.full_name AS visited_by_name
       FROM household_visits v LEFT JOIN users u ON u.id = v.visited_by WHERE v.household_id = $1 AND v.round_id = $2`,
    [hh.id, round.id]
  )).rows[0];
  if (other) {
    return reject('visit_exists', 'This household was already visited in this round.', {
      existing: { uuid: other.uuid, outcome: other.outcome, date_of_visit: dateStr(other.date_of_visit), attempts: other.attempts, visited_by_name: other.visited_by_name },
    });
  }
  const row = (await client.query(
    `INSERT INTO household_visits (uuid, household_id, round_id, date_of_visit, outcome, attempts, notice_given, notes, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [op.uuid, hh.id, round.id, data.date_of_visit, data.outcome, data.attempts, data.notice_given, data.notes ?? null, data.snapshot ?? null]
  )).rows[0];
  return { status: 'applied', id: parseInt(row.id, 10) };
}

async function updateVisit(client, ctx, op) {
  const cur = (await client.query(
    'SELECT v.id, v.visited_by, h.zone_id FROM household_visits v JOIN households h ON h.id = v.household_id WHERE v.uuid = $1 FOR UPDATE OF v', [op.uuid]
  )).rows[0];
  if (!cur) return reject('not_found', 'The visit was not found.');
  if (!zoneOk(ctx.user, cur.zone_id)) return reject('purok_not_assigned', 'This purok is not assigned to you.');
  if (String(cur.visited_by) !== String(ctx.user.id)) return reject('visit_other_worker', 'Another worker recorded this visit.');
  const payload = op.payload || {};
  const unknown = Object.keys(payload).filter((k) => !VISIT_COLS.includes(k));
  if (unknown.length || Object.keys(payload).length === 0) return reject('validation_failed', unknown.length ? `Unknown fields: ${unknown.join(', ')}` : 'Nothing to update.', { field: unknown[0] });
  const check = visitFieldsSchema.partial().safeParse(payload);
  if (!check.success) return reject('validation_failed', 'The visit has invalid fields.', { issues: issuesOf(check.error) });
  const names = Object.keys(payload);
  const params = [...names.map((k) => payload[k]), cur.id];
  await client.query(`UPDATE household_visits SET ${names.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${params.length}`, params);
  return { status: 'applied' };
}

async function runOp(client, ctx, op) {
  if (op.entity === 'visit') {
    if (op.action === 'create') return createVisit(client, ctx, op);
    if (op.action === 'update') return updateVisit(client, ctx, op);
    return reject('validation_failed', 'A visit cannot be deactivated or restored.', { field: 'action' });
  }
  if (op.action === 'create') return op.entity === 'household' ? createHousehold(client, ctx, op) : createResident(client, ctx, op);
  if (op.action === 'update') return updateRow(client, ctx, op);
  return setActive(client, ctx, op);
}

/** Turns a database refusal into a rejected result. Anything else is a real failure and is thrown again. */
function mapDbError(err) {
  if (err.code === '23505' && err.constraint === 'household_visits_once_per_round') return reject('visit_exists', 'This household was already visited in this round.');
  if (err.code === '23505') return reject('duplicate_resident', 'A record with the same unique value already exists.', { detail: err.constraint });
  if (err.code === '23514' || err.code === '23503') return reject('validation_failed', 'The database refused the change.', { detail: err.constraint });
  if (err.code === '42501') return reject('round_closed', 'This round is closed. Late visits go to the next round.');
  throw err;
}

const replayOf = (rows, ops) => {
  const stored = new Map(rows.map((r) => [r.op_id, r.result]));
  return ops.map((o) => (stored.has(o.op_id)
    ? { op_id: o.op_id, status: 'duplicate_op', result: stored.get(o.op_id) }
    : { op_id: o.op_id, ...reject('group_rolled_back', 'Another change in this visit was refused, so none were saved.') }));
};

/**
 * Ops of one visit (same group_id) in ONE transaction: either all of them land or none (BUILD_PLAN.md 8.6).
 * If one op is not applied, everything rolls back. That op keeps its own result (conflict or rejected);
 * the others come back rejected with group_rolled_back. Every result is stored, so a replay changes nothing.
 */
async function processGroup(user, deviceId, ops) {
  const ctx = { user, deviceId };
  const ids = ops.map((o) => o.op_id);
  try {
    return await withTransaction(user, async (client) => {
      const seen = await client.query('SELECT op_id, result FROM sync_ops WHERE op_id = ANY($1::uuid[])', [ids]);
      if (seen.rows.length) return replayOf(seen.rows, ops);

      await client.query('SAVEPOINT grp');
      let failed = null;
      for (const op of ops) {
        await client.query('SAVEPOINT op');
        let result;
        try {
          result = await runOp(client, ctx, op);
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT op');
          result = mapDbError(err);
        }
        if (result.status !== 'applied') { failed = { op, result }; break; }
        ops.find((o) => o.op_id === op.op_id).result = result;
      }
      let out;
      if (failed) {
        await client.query('ROLLBACK TO SAVEPOINT grp');
        out = ops.map((o) => (o.op_id === failed.op.op_id
          ? { op_id: o.op_id, ...failed.result }
          : { op_id: o.op_id, ...reject('group_rolled_back', 'Another change in this visit was refused, so none were saved.', { failed_op_id: failed.op.op_id }) }));
      } else {
        out = ops.map((o) => ({ op_id: o.op_id, ...o.result }));
      }
      for (const r of out) {
        const { op_id: opId, ...stored } = r;
        await client.query('INSERT INTO sync_ops (op_id, user_id, device_id, result) VALUES ($1, $2, $3, $4)', [opId, user.id, deviceId, stored]);
      }
      return out;
    });
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'sync_ops_pkey') {
      const seen = await query('SELECT op_id, result FROM sync_ops WHERE op_id = ANY($1::uuid[])', [ids]);
      if (seen.rows.length) return replayOf(seen.rows, ops);
    }
    throw err;
  }
}

/** One op, one transaction: audit triggers stamp the user, and the stored result commits with the change. */
async function processOp(user, deviceId, op) {
  const ctx = { user, deviceId };
  const attempt = () => withTransaction(user, async (client) => {
    const seen = await client.query('SELECT result FROM sync_ops WHERE op_id = $1', [op.op_id]);
    if (seen.rows.length) return { op_id: op.op_id, status: 'duplicate_op', result: seen.rows[0].result };

    await client.query('SAVEPOINT op');
    let result;
    try {
      result = await runOp(client, ctx, op);
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT op');
      result = mapDbError(err);
    }
    if (result.status !== 'applied') await client.query('ROLLBACK TO SAVEPOINT op');
    await client.query('INSERT INTO sync_ops (op_id, user_id, device_id, result) VALUES ($1, $2, $3, $4)', [op.op_id, user.id, deviceId, result]);
    return { op_id: op.op_id, ...result };
  });
  try {
    return await attempt();
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'sync_ops_pkey') {
      // The same op arrived twice at once. The other request won; return its stored result.
      const seen = await query('SELECT result FROM sync_ops WHERE op_id = $1', [op.op_id]);
      if (seen.rows.length) return { op_id: op.op_id, status: 'duplicate_op', result: seen.rows[0].result };
    }
    throw err;
  }
}

/** The device must be registered, belong to this user, and not be revoked. Updates last_seen_at. */
async function assertDevice(user, deviceId) {
  const dev = (await query('SELECT id, user_id, revoked_at FROM devices WHERE id = $1', [deviceId])).rows[0];
  if (!dev) throw new AppError(403, 'device_not_registered', 'Register this device first.');
  if (String(dev.user_id) !== String(user.id)) throw new AppError(403, 'forbidden', 'This device belongs to another account.');
  if (dev.revoked_at) throw new AppError(403, 'device_revoked', 'This device was revoked. Ask an Admin.');
  return dev;
}

/**
 * POST /api/sync/push (BHW)
 * Body: { device_id, ops: [{ op_id, entity, uuid, action, payload, base_version }] }, at most 50, in order.
 * Result per op: applied, duplicate_op, conflict, or rejected. Safe to retry: a replayed op_id changes nothing.
 */
syncRouter.post('/push', pushLimiter, requireAuth, requireRole('BHW'), async (req, res, next) => {
  try {
    const body = pushSchema.parse(req.body);
    const dev = await assertDevice(req.user, body.device_id);
    await withTransaction(req.user, (c) => c.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [dev.id]));

    // Consecutive ops with the same group_id form one visit. The phone never splits a group across pushes.
    const results = [];
    for (let i = 0; i < body.ops.length;) {
      const op = body.ops[i];
      if (!op.group_id) { results.push(await processOp(req.user, dev.id, op)); i += 1; continue; }
      let j = i;
      while (j < body.ops.length && body.ops[j].group_id === op.group_id) j += 1;
      results.push(...await processGroup(req.user, dev.id, body.ops.slice(i, j)));
      i = j;
    }
    res.status(200).json({ results });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Pull
// ---------------------------------------------------------------------------
const pullSchema = z.object({
  device_id: z.string().uuid(),
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

const householdOut = (h) => ({
  uuid: h.uuid, household_no: h.household_no, zone_id: parseInt(h.zone_id, 10), row_version: h.row_version,
  is_active: h.is_active, deactivation_reason: h.deactivation_reason || null,
  ...Object.fromEntries(HOUSEHOLD_COLS.filter((c) => c !== 'zone_id').map((c) => [c, norm(h[c])])),
  updated_at: new Date(h.updated_at).toISOString(),
});
const roundOut = (r) => ({
  uuid: r.uuid, name: r.name, round_type: r.round_type, starts_on: dateStr(r.starts_on), ends_on: dateStr(r.ends_on),
  status: r.status, zone_ids: r.zone_ids.map((z) => parseInt(z, 10)),
});
const visitOut = (v) => ({
  uuid: v.uuid, household_uuid: v.household_uuid, round_uuid: v.round_uuid, date_of_visit: dateStr(v.date_of_visit), outcome: v.outcome,
  attempts: v.attempts, notice_given: v.notice_given, notes: v.notes, snapshot: v.snapshot, visited_by: v.visited_by == null ? null : parseInt(v.visited_by, 10),
  updated_at: new Date(v.updated_at).toISOString(),
});
const residentOut = (r, conds) => ({
  uuid: r.uuid, household_uuid: r.household_uuid, row_version: r.row_version,
  is_active: r.is_active, deactivation_reason: r.deactivation_reason || null,
  ...Object.fromEntries(RESIDENT_COLS.map((c) => [c, norm(r[c])])),
  medical_conditions: conds.get(String(r.id)) || [],
  updated_at: new Date(r.updated_at).toISOString(),
});

/**
 * GET /api/sync/pull?device_id=&since=&limit= (BHW)
 * Rows changed in the BHW's puroks after the cursor, newest state of each, deactivated rows included.
 * The cursor is a change_log id (the log is append-only, so it is an ordered feed). since=0 is the first
 * pull on a device and walks the whole feed. Repeat with the returned cursor while has_more is true.
 */
syncRouter.get('/pull', requireAuth, requireRole('BHW'), async (req, res, next) => {
  const client = await connect();
  try {
    const qp = pullSchema.parse(req.query);
    const dev = await assertDevice(req.user, qp.device_id);
    await client.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [dev.id]);

    // One snapshot, so the feed page and the cursor agree.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const zones = req.user.zone_ids || [];
    const feed = (await client.query(
      `SELECT cl.id, cl.table_name, cl.record_id
         FROM change_log cl
         LEFT JOIN households h  ON cl.table_name = 'households' AND h.id = cl.record_id
         LEFT JOIN residents r   ON cl.table_name IN ('residents', 'resident_medical_conditions') AND r.id = cl.record_id
         LEFT JOIN households hr ON hr.id = r.household_id
         LEFT JOIN household_visits v ON cl.table_name = 'household_visits' AND v.id = cl.record_id
         LEFT JOIN households hv ON hv.id = v.household_id
         LEFT JOIN visit_rounds vr ON cl.table_name = 'visit_rounds' AND vr.id = cl.record_id
        WHERE cl.id > $1
          AND cl.action <> 'VIEW'
          AND cl.table_name IN ('households', 'residents', 'resident_medical_conditions', 'household_visits', 'visit_rounds')
          AND (COALESCE(h.zone_id, hr.zone_id, hv.zone_id) = ANY($2::bigint[]) OR vr.zone_ids && $2::bigint[])
        ORDER BY cl.id
        LIMIT $3`,
      [qp.since, zones, qp.limit]
    )).rows;
    const hasMore = feed.length === qp.limit;
    const head = (await client.query('SELECT coalesce(max(id), 0)::bigint AS id FROM change_log')).rows[0].id;
    const cursor = hasMore ? Number(feed[feed.length - 1].id) : Math.max(qp.since, Number(head));

    const idsOf = (names) => [...new Set(feed.filter((f) => names.includes(f.table_name)).map((f) => String(f.record_id)))];
    const hhIds = idsOf(['households']);
    const resIds = idsOf(['residents', 'resident_medical_conditions']);
    const visitIds = idsOf(['household_visits']);
    const roundIds = idsOf(['visit_rounds']);
    const roundRows = roundIds.length ? (await client.query('SELECT * FROM visit_rounds WHERE id = ANY($1::bigint[]) ORDER BY id', [roundIds])).rows : [];
    const visitRows = visitIds.length
      ? (await client.query(
        `SELECT v.*, h.uuid AS household_uuid, r.uuid AS round_uuid FROM household_visits v
           JOIN households h ON h.id = v.household_id JOIN visit_rounds r ON r.id = v.round_id WHERE v.id = ANY($1::bigint[]) ORDER BY v.id`, [visitIds]
      )).rows : [];

    const hhRows = hhIds.length
      ? (await client.query('SELECT * FROM households WHERE id = ANY($1::bigint[]) ORDER BY id', [hhIds])).rows : [];
    const resRows = resIds.length
      ? (await client.query(
        'SELECT r.*, h.uuid AS household_uuid FROM residents r JOIN households h ON h.id = r.household_id WHERE r.id = ANY($1::bigint[]) ORDER BY r.id', [resIds]
      )).rows : [];
    const conds = new Map();
    if (resIds.length) {
      const cRows = (await client.query(
        'SELECT resident_id, condition_code, other_specify FROM resident_medical_conditions WHERE resident_id = ANY($1::bigint[]) ORDER BY resident_id, condition_code', [resIds]
      )).rows;
      for (const c of cRows) {
        const k = String(c.resident_id);
        if (!conds.has(k)) conds.set(k, []);
        conds.get(k).push({ condition_code: c.condition_code, other_specify: c.other_specify });
      }
    }
    await client.query('COMMIT');

    res.status(200).json({
      cursor,
      has_more: hasMore,
      households: hhRows.map(householdOut),
      residents: resRows.map((r) => residentOut(r, conds)),
      rounds: roundRows.map(roundOut),
      visits: visitRows.map(visitOut),
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* connection already closed */ }
    next(err);
  } finally {
    client.release();
  }
});
