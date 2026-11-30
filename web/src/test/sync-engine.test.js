import 'fake-indexeddb/auto';
import { test, expect, afterEach, beforeEach } from 'vitest';
import { LocalStore } from '../db/store.js';
import { SyncEngine } from '../sync/engine.js';
import { newHouseholdChange, updateResidentChange, deactivateResidentChange, visitChange, updateVisitChange, pendingLabel, isPending } from '../sync/ops.js';

let n = 0;
let store;
let calls;
let online;
let handlers;
const opened = [];

/** Fake API: records every call, and answers pushes with `handlers.push(op)` (default: applied). */
const api = async (endpoint, options = {}) => {
  const body = options.body ? JSON.parse(options.body) : null;
  calls.push({ endpoint, method: options.method || 'GET', body });
  if (endpoint === '/api/devices') return handlers.devices?.(body) ?? { id: body.id };
  if (endpoint === '/api/lookups') return handlers.lookups?.() ?? { education_levels: [{ code: 'HG' }] };
  if (endpoint === '/api/sync/push') return { results: body.ops.map((op) => ({ op_id: op.op_id, ...(handlers.push?.(op) ?? { status: 'applied', row_version: op.action === 'create' ? 1 : (op.base_version ?? 1) + 1 }) })) };
  if (endpoint.startsWith('/api/sync/pull')) return handlers.pull?.(new URLSearchParams(endpoint.split('?')[1])) ?? { cursor: 0, has_more: false, households: [], residents: [] };
  throw new Error(`unexpected ${endpoint}`);
};
const engine = (over = {}) => new SyncEngine({ store, api, isOnline: () => online, now: () => 1000, ...over });
const pushCalls = () => calls.filter((c) => c.endpoint === '/api/sync/push');

beforeEach(async () => {
  store = new LocalStore({ name: `eng${++n}`, iterations: 1000 });
  opened.push(store);
  await store.setPin('123456');
  calls = [];
  online = true;
  handlers = {};
});
afterEach(() => { opened.splice(0).forEach((s) => s.close()); });

const member = (first, rel = 'HEAD') => ({ last_name: 'Cruz', first_name: first, relation_to_head: rel, birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] });
const encode = async (members = [member('Ana')]) => {
  const change = newHouseholdChange({ zone_id: 1, date_of_visit: '2026-11-30', address_line: 'River St.' }, members);
  await store.commitChange(change);
  return change;
};

test('an offline household gets a PENDING label and queues household then members in order, in one commit', async () => {
  const c = await encode([member('Ana'), member('Ben', 'SON')]);
  const h = c.households[0];
  expect(h.household_no).toBe(pendingLabel(h.uuid));
  expect(isPending(h.household_no)).toBe(true);
  expect((await store.getHousehold(h.uuid)).sync_state).toBe('saved');
  expect((await store.listOutbox()).map((o) => `${o.entity}:${o.action}`)).toEqual(['household:create', 'resident:create', 'resident:create']);
  expect((await store.listOutbox())[1].payload.household_uuid).toBe(h.uuid);
  expect((await store.residentsOf(h.uuid)).length).toBe(2);
});

test('push: applied ops finish, the real household number replaces the label, and the outbox empties', async () => {
  const c = await encode();
  handlers.push = (op) => (op.entity === 'household' ? { status: 'applied', household_no: '202611-BHCT-00007', row_version: 1 } : { status: 'applied', row_version: 1 });
  const e = engine();
  await e.run();
  expect(e.state.phase).toBe('idle');
  expect(e.state.pending).toBe(0);
  const h = await store.getHousehold(c.households[0].uuid);
  expect(h.household_no).toBe('202611-BHCT-00007');
  expect(h.sync_state).toBe('synced');
  expect((await store.getResident(c.residents[0].uuid)).sync_state).toBe('synced');
  expect(await store.getMeta('last_sync_at')).toBe(1000);
});

test('ops are sent in outbox order, in batches of 50', async () => {
  const members = Array.from({ length: 119 }, (_, i) => member(`M${i}`, i === 0 ? 'HEAD' : 'OTHER'));
  await encode(members); // 1 household + 119 residents = 120 ops
  await engine().run();
  const batches = pushCalls().map((c) => c.body.ops.length);
  expect(batches).toEqual([50, 50, 20]);
  const sent = pushCalls().flatMap((c) => c.body.ops.map((o) => o.entity));
  expect(sent[0]).toBe('household');
  expect(sent.slice(1).every((x) => x === 'resident')).toBe(true);
  expect(await store.outboxCount()).toBe(0);
});

test('a replayed op (duplicate_op) counts as done', async () => {
  const c = await encode();
  handlers.push = (op) => ({ status: 'duplicate_op', result: { status: 'applied', row_version: 1, ...(op.entity === 'household' ? { household_no: '202611-BHCT-00001' } : {}) } });
  await engine().run();
  expect(await store.outboxCount()).toBe(0);
  expect((await store.getHousehold(c.households[0].uuid)).household_no).toBe('202611-BHCT-00001');
});

test('conflict and rejected ops go to Needs attention, mark the row, and later ops still run', async () => {
  const c = await encode([member('Ana')]);
  const rid = c.residents[0].uuid;
  // first sync: everything applied
  await engine().run();
  const r1 = await store.getResident(rid);
  await store.commitChange(updateResidentChange(r1, { occupation: 'Mason' }));
  await store.commitChange(updateResidentChange({ ...r1, row_version: 2 }, { civil_status_code: 'S' }));
  handlers.push = (op) => (op.payload.occupation
    ? { status: 'conflict', conflicts: [{ field: 'occupation', mine: 'Mason', server: 'Vendor' }], row_version: 3 }
    : { status: 'rejected', code: 'purok_not_assigned', message: 'No.' });
  const e = engine();
  await e.run();
  expect(await store.outboxCount()).toBe(0);
  const att = await store.listAttention();
  expect(att.map((a) => a.kind)).toEqual(['conflict', 'rejected']);
  expect(att[0].payload).toEqual({ occupation: 'Mason' });
  expect(att[0].result.conflicts[0].field).toBe('occupation');
  expect((await store.getResident(rid)).sync_state).toBe('conflict');
  expect(e.state.attention).toBe(2);
});

test('a fuzzy-duplicate flag is saved for review while the op still counts as applied', async () => {
  await encode([member('Ana')]);
  handlers.push = (op) => (op.entity === 'resident'
    ? { status: 'applied', row_version: 1, possible_duplicates: [{ name: 'Cruz, Anna', household_no: '202611-BHCT-00002', similarity: 0.8 }] }
    : { status: 'applied', row_version: 1, household_no: '202611-BHCT-00009' });
  await engine().run();
  const att = await store.listAttention();
  expect(att.map((a) => a.kind)).toEqual(['possible_duplicate']);
  expect(await store.outboxCount()).toBe(0);
});

test('an edit queued behind another op on the same row keeps the row as Saved on phone', async () => {
  const c = await encode([member('Ana')]);
  await engine().run();
  const r = await store.getResident(c.residents[0].uuid);
  await store.commitChange(updateResidentChange(r, { occupation: 'A' }));
  await store.commitChange(deactivateResidentChange({ ...r, row_version: 1 }, 'Moved'));
  const e = engine({ batchSize: 1 });
  handlers.push = (op) => ({ status: 'applied', row_version: op.action === 'update' ? 2 : 3 });
  // after the first batch the second op is still queued, so the row is not "synced" yet
  let seen;
  const orig = e.store.removeOutbox.bind(e.store);
  e.store.removeOutbox = async (ids) => { await orig(ids); seen ??= (await store.getResident(c.residents[0].uuid)).sync_state; };
  await e.run();
  expect(seen).toBe('saved');
  expect((await store.getResident(c.residents[0].uuid)).sync_state).toBe('synced');
});

test('pull: applies server rows, saves the cursor, and loops while has_more', async () => {
  const hh = (uuid) => ({ uuid, zone_id: 1, household_no: `202611-BHCT-0000${uuid}`, date_of_visit: '2026-11-01', row_version: 1, is_active: true, updated_at: '2026-11-01T00:00:00Z', address_line: null });
  const rs = (uuid, h) => ({ uuid, household_uuid: h, row_version: 1, is_active: true, updated_at: '2026-11-01T00:00:00Z', last_name: 'Reyes', first_name: uuid, birth_date: '1960-01-01', medical_conditions: [{ condition_code: 'HPN', other_specify: null }] });
  handlers.pull = (q) => (q.get('since') === '0'
    ? { cursor: 10, has_more: true, households: [hh('1')], residents: [rs('a', '1')] }
    : { cursor: 25, has_more: false, households: [hh('2')], residents: [rs('b', '2')] });
  await engine().run();
  const pulls = calls.filter((c) => c.endpoint.startsWith('/api/sync/pull'));
  expect(pulls.length).toBe(2);
  expect(pulls[1].endpoint).toContain('since=10');
  expect(await store.getMeta('last_pull_cursor')).toBe(25);
  expect((await store.listHouseholds()).map((h) => h.uuid).sort()).toEqual(['1', '2']);
  expect((await store.getResident('a')).medical_conditions).toEqual([{ condition_code: 'HPN', other_specify: null }]);
  // the next run starts from the saved cursor
  calls.length = 0;
  await engine().run();
  expect(calls.find((c) => c.endpoint.startsWith('/api/sync/pull')).endpoint).toContain('since=25');
});

test('pull never overwrites a row with unsent edits', async () => {
  const c = await encode([member('Ana')]);
  const rid = c.residents[0].uuid;
  handlers.push = () => ({ status: 'rejected', code: 'x', message: 'x' }); // keep the local row unsynced: mark conflict
  handlers.pull = () => ({ cursor: 5, has_more: false, households: [], residents: [{ uuid: rid, household_uuid: c.households[0].uuid, row_version: 9, is_active: true, updated_at: 'x', last_name: 'Server', first_name: 'Copy' }] });
  await engine().run();
  const r = await store.getResident(rid);
  expect(r.last_name).toBe('Cruz'); // local copy kept
});

test('offline: no network calls, state is offline, outbox kept; online run then works', async () => {
  await encode();
  online = false;
  const e = engine();
  await e.run();
  expect(calls.length).toBe(0);
  expect(e.state.phase).toBe('offline');
  expect(e.state.pending).toBe(2);
  online = true;
  await e.run();
  expect(e.state.phase).toBe('idle');
  expect(e.state.pending).toBe(0);
});

test('a network failure keeps the outbox and reports an error; the next run succeeds', async () => {
  await encode();
  let fail = true;
  const flaky = (endpoint, o) => { if (endpoint === '/api/sync/push' && fail) throw new TypeError('Failed to fetch'); return api(endpoint, o); };
  const e = engine({ api: flaky });
  await e.run();
  expect(e.state.phase).toBe('error');
  expect(e.state.error).toContain('Failed to fetch');
  expect(await store.outboxCount()).toBe(2);
  fail = false;
  await e.run();
  expect(e.state.phase).toBe('idle');
  expect(await store.outboxCount()).toBe(0);
});

test('a revoked device stops syncing and says so', async () => {
  await encode();
  const e = engine({ api: (endpoint, o) => { if (endpoint === '/api/devices') { const err = new Error('This device was revoked.'); err.code = 'device_revoked'; throw err; } return api(endpoint, o); } });
  await e.run();
  expect(e.state.phase).toBe('revoked');
  calls.length = 0;
  await e.run();
  expect(calls.length).toBe(0);
  expect(await store.outboxCount()).toBe(0); // a revoked device wipes everything
  expect(await store.db.households.count()).toBe(0);
});

test('a locked store does nothing', async () => {
  await encode();
  store.lock();
  const e = engine();
  await e.run();
  expect(e.state.phase).toBe('locked');
  expect(calls.length).toBe(0);
});

test('single flight: overlapping runs share one run', async () => {
  await encode();
  const e = engine();
  await Promise.all([e.run(), e.run(), e.run()]);
  expect(calls.filter((c) => c.endpoint === '/api/devices').length).toBe(1);
  expect(pushCalls().length).toBe(1);
});

test('the device is registered once with its own id, and lookups are fetched once', async () => {
  const e = engine();
  await e.run();
  await e.run();
  const reg = calls.filter((c) => c.endpoint === '/api/devices');
  expect(reg.length).toBe(1);
  expect(reg[0].body.id).toBe(await store.getMeta('device_id'));
  expect(calls.filter((c) => c.endpoint === '/api/lookups').length).toBe(1);
  expect((await store.getLookups()).education_levels).toEqual([{ code: 'HG' }]);
});

test('replaying the same push after a crash is safe: ops keep their op_id', async () => {
  await encode();
  const ids = (await store.listOutbox()).map((o) => o.op_id);
  let crashed = false;
  const crashAfterSend = async (endpoint, o) => { const r = await api(endpoint, o); if (endpoint === '/api/sync/push' && !crashed) { crashed = true; throw new TypeError('connection lost'); } return r; };
  const e = engine({ api: crashAfterSend });
  await e.run();
  expect(await store.outboxCount()).toBe(2); // the response was lost, so nothing was removed
  await e.run();
  expect(await store.outboxCount()).toBe(0);
  const sentTwice = pushCalls().map((c) => c.body.ops.map((o) => o.op_id));
  expect(sentTwice[0]).toEqual(ids);
  expect(sentTwice[1]).toEqual(ids);
});

test('subscribers get state updates', async () => {
  const e = engine();
  const phases = [];
  e.subscribe((s) => phases.push(s.phase));
  await e.run();
  expect(phases).toContain('syncing');
  expect(phases.at(-1)).toBe('idle');
});

// ---- T25: rounds and visits ----
const ROUND = { uuid: '11111111-1111-4111-8111-111111111111', name: '2027 Q1', round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', status: 'OPEN', zone_ids: [1] };

/** A synced household with two members, then a visit that changes both and adds a newborn. */
async function visited() {
  const c = await encode([member('Ana'), member('Ben', 'SPOUSE')]);
  await engine().run();
  const [hh] = await store.listHouseholds();
  const members = await store.residentsOf(hh.uuid);
  const ana = members.find((m) => m.first_name === 'Ana');
  const ben = members.find((m) => m.first_name === 'Ben');
  const change = visitChange({
    household: hh, members, round: ROUND, date_of_visit: '2027-01-15', notice_given: true,
    changes: [
      { type: 'update', resident: ana, patch: { occupation: 'Nurse' } },
      { type: 'left', resident: ben, reason: 'MOVED_OUT_BRGY' },
      { type: 'add', member: { ...member('Cara', 'CHILD'), birth_date: '2027-01-10' } },
    ],
  });
  return { c, hh, change };
}

test('a visit saves its member changes, snapshot, and ops together, all in one group', async () => {
  const { change } = await visited();
  await store.commitChange(change);
  const out = await store.listOutbox();
  expect(out.map((o) => `${o.entity}:${o.action}`)).toEqual(['resident:update', 'resident:deactivate', 'resident:create', 'visit:create']);
  expect(new Set(out.map((o) => o.group_id)).size).toBe(1);
  expect(out[0].group_id).toBeTruthy();
  const v = await store.getVisit(ROUND.uuid, change.visits[0].household_uuid);
  expect(v.outcome).toBe('VISITED');
  expect(v.sync_state).toBe('saved');
  expect(v.snapshot.members.map((m) => m.first_name).sort()).toEqual(['Ana', 'Cara']); // Ben left, Cara is new
  expect(v.snapshot.members.find((m) => m.first_name === 'Ana').occupation).toBe('Nurse');
});

test('visit notes and snapshot are encrypted at rest', async () => {
  const { change } = await visited();
  await store.commitChange({ ...change, visits: change.visits.map((x) => ({ ...x, notes: 'Zzyzx secret note' })) });
  const dump = JSON.stringify(await store.db.household_visits.toArray(), (k, val) => (val instanceof Uint8Array ? Array.from(val) : val));
  for (const secret of ['Zzyzx', 'Nurse', 'Cruz']) expect(dump).not.toContain(secret);
  expect(JSON.parse(dump)[0].outcome).toBe('VISITED'); // plain: needed to group the round list
});

test('the ops of one visit travel in the same push, even when the batch size is smaller', async () => {
  const { change } = await visited();
  await store.commitChange(change);
  calls.length = 0;
  await engine({ batchSize: 2 }).run();
  const sizes = pushCalls().map((c) => c.body.ops.length);
  expect(sizes).toEqual([4]);
  expect(pushCalls()[0].body.ops.every((o) => o.group_id === pushCalls()[0].body.ops[0].group_id)).toBe(true);
  expect(await store.outboxCount()).toBe(0);
});

test('groups are never split: two groups under a small batch size go in two pushes', async () => {
  const { hh, change } = await visited();
  await store.commitChange(change);
  const second = visitChange({ household: hh, members: [], round: { ...ROUND, uuid: '22222222-2222-4222-8222-222222222222' }, date_of_visit: '2027-02-01', outcome: 'NOT_HOME' });
  await store.commitChange(second);
  calls.length = 0;
  await engine({ batchSize: 4 }).run();
  expect(pushCalls().map((c) => c.body.ops.length)).toEqual([4, 1]);
});

test('a refused group lands in Needs attention as a whole, with the failing op named', async () => {
  const { change } = await visited();
  await store.commitChange(change);
  const failing = change.ops.find((o) => o.entity === 'visit').op_id;
  handlers.push = (o) => (o.op_id === failing
    ? { status: 'rejected', code: 'visit_exists', message: 'This household was already visited in this round.', existing: { uuid: 'x', outcome: 'NOT_HOME', date_of_visit: '2027-01-14', visited_by_name: 'Demo BHW Two' } }
    : { status: 'rejected', code: 'group_rolled_back', message: 'Another change in this visit was refused, so none were saved.', failed_op_id: failing });
  const e = engine();
  await e.run();
  expect(await store.outboxCount()).toBe(0);
  const att = await store.listAttention();
  expect(att).toHaveLength(4);
  const visit = att.find((a) => a.entity === 'visit');
  expect(visit.result.code).toBe('visit_exists');
  expect(visit.result.existing.visited_by_name).toBe('Demo BHW Two');
  expect(att.filter((a) => a.result.code === 'group_rolled_back')).toHaveLength(3);
  expect((await store.getVisit(ROUND.uuid, visit.payload.household_uuid)).sync_state).toBe('conflict');
  expect(e.state.attention).toBe(4);
});

test('a pull stores rounds and visits, and does not overwrite a visit that is still unsent', async () => {
  const { hh, change } = await visited();
  await store.commitChange(change);
  handlers.push = () => ({ status: 'rejected', code: 'x', message: 'no' }); // keep it unsent-ish: nothing applies
  handlers.pull = () => ({
    cursor: 5, has_more: false, households: [], residents: [],
    rounds: [ROUND],
    visits: [{ uuid: change.visits[0].uuid, household_uuid: hh.uuid, round_uuid: ROUND.uuid, date_of_visit: '2027-01-01', outcome: 'REFUSED', attempts: 1, notice_given: false, notes: null, snapshot: null }],
  });
  await engine().run(); // the push settles the visit as a conflict, so the server copy must not replace it
  expect((await store.listRounds()).map((r) => r.name)).toEqual(['2027 Q1']);
  expect((await store.openRoundFor([1])).uuid).toBe(ROUND.uuid);
  expect(await store.openRoundFor([2])).toBeUndefined();
  expect((await store.getVisit(ROUND.uuid, hh.uuid)).outcome).toBe('VISITED');
});

test('a Not home visit can be updated to Visited and syncs as an update', async () => {
  const { hh } = await visited();
  const first = visitChange({ household: hh, members: [], round: ROUND, date_of_visit: '2027-01-15', outcome: 'NOT_HOME' });
  await store.commitChange(first);
  await engine().run();
  const v = await store.getVisit(ROUND.uuid, hh.uuid);
  expect(v.sync_state).toBe('synced');
  await store.commitChange(updateVisitChange(v, { outcome: 'VISITED', attempts: 2 }));
  expect((await store.getVisit(ROUND.uuid, hh.uuid)).outcome).toBe('VISITED');
  calls.length = 0;
  await engine().run();
  expect(pushCalls()[0].body.ops).toMatchObject([{ entity: 'visit', action: 'update', payload: { outcome: 'VISITED', attempts: 2 } }]);
  expect((await store.getVisit(ROUND.uuid, hh.uuid)).sync_state).toBe('synced');
});
