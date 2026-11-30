import 'fake-indexeddb/auto';
import { test, expect, afterEach, beforeEach } from 'vitest';
import { LocalStore } from '../db/store.js';
import { newHouseholdChange, updateResidentChange } from '../sync/ops.js';
import { keepMine, keepServer, dismissRejected, acknowledge } from '../sync/attention.js';

let n = 0;
let store;
beforeEach(async () => { store = new LocalStore({ name: `att${++n}`, iterations: 1000 }); await store.setPin('123456'); });
afterEach(() => store.close());

const member = { last_name: 'Cruz', first_name: 'Ana', relation_to_head: 'HEAD', birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] };

/** A synced resident whose edit came back as a conflict. */
async function conflicted() {
  const c = newHouseholdChange({ zone_id: 1, date_of_visit: '2026-11-30' }, [member]);
  await store.commitChange({ households: c.households, residents: c.residents.map((r) => ({ ...r, sync_state: 'synced' })) });
  const r = await store.getResident(c.residents[0].uuid);
  const edit = updateResidentChange(r, { occupation: 'Mason' });
  await store.commitChange(edit);
  const op = edit.ops[0];
  await store.removeOutbox((await store.db.outbox.toArray()).map((o) => o.id));
  await store.addAttention({ ...op, kind: 'conflict', status: 'conflict', payload: op.payload, result: { status: 'conflict', row_version: 3, conflicts: [{ field: 'occupation', mine: 'Mason', server: 'Vendor' }] } });
  await store.db.residents.update(r.uuid, { sync_state: 'conflict' });
  return { rid: r.uuid, item: (await store.listAttention())[0] };
}

test('Keep mine queues the same change on top of the server version', async () => {
  const { rid, item } = await conflicted();
  await keepMine(store, item);
  expect(await store.attentionCount()).toBe(0);
  const [op] = await store.listOutbox();
  expect(op).toMatchObject({ uuid: rid, action: 'update', base_version: 3, payload: { occupation: 'Mason' } });
  expect(op.op_id).not.toBe(item.op_id);
  const r = await store.getResident(rid);
  expect(r.occupation).toBe('Mason');
  expect(r.sync_state).toBe('saved');
});

test('Keep server takes the server value and sends nothing', async () => {
  const { rid, item } = await conflicted();
  await keepServer(store, item);
  expect(await store.attentionCount()).toBe(0);
  expect(await store.outboxCount()).toBe(0);
  const r = await store.getResident(rid);
  expect(r.occupation).toBe('Vendor');
  expect(r.row_version).toBe(3);
  expect(r.sync_state).toBe('synced');
});

test('removing a rejected create drops the unsent household and its members', async () => {
  const c = newHouseholdChange({ zone_id: 1, date_of_visit: '2026-11-30' }, [member]);
  await store.commitChange(c);
  const op = c.ops[0];
  await store.addAttention({ ...op, kind: 'rejected', status: 'rejected', payload: op.payload, result: { code: 'purok_not_assigned', message: 'No.' } });
  await dismissRejected(store, (await store.listAttention())[0]);
  expect(await store.listHouseholds()).toHaveLength(0);
  expect(await store.listResidents()).toHaveLength(0);
  expect(await store.attentionCount()).toBe(0);
});

test('marking a duplicate flag as checked keeps the record', async () => {
  const c = newHouseholdChange({ zone_id: 1, date_of_visit: '2026-11-30' }, [member]);
  await store.commitChange({ households: c.households, residents: c.residents });
  await store.addAttention({ op_id: 'x', entity: 'resident', uuid: c.residents[0].uuid, action: 'create', kind: 'possible_duplicate', status: 'applied', result: { possible_duplicates: [] } });
  await acknowledge(store, (await store.listAttention())[0]);
  expect(await store.attentionCount()).toBe(0);
  expect(await store.listResidents()).toHaveLength(1);
});
