// Resolving Needs attention items (BUILD_PLAN.md 7.7). Every item is decided by a person, never by the app.
import { uuid } from './ops.js';

const tableOf = (store, entity) => (entity === 'household' ? store.db.households : store.db.residents);
const readRow = (store, item) => (item.entity === 'household' ? store.getHousehold(item.uuid) : store.getResident(item.uuid));
const writeRow = (store, item, row) => store.commitChange(item.entity === 'household' ? { households: [row] } : { residents: [row] });

/** True while an op for this row still waits in the outbox (plain fields only, no decrypting). */
async function stillQueued(store, rowUuid) {
  return (await store.db.outbox.toArray()).some((o) => o.uuid === rowUuid);
}

async function settleRowState(store, item) {
  const row = await tableOf(store, item.entity).get(item.uuid);
  if (!row) return;
  const others = (await store.db.attention.toArray()).some((a) => a.uuid === item.uuid && a.id !== item.id && a.status !== 'applied');
  const state = others ? 'conflict' : (await stillQueued(store, item.uuid)) ? 'saved' : 'synced';
  await tableOf(store, item.entity).update(item.uuid, { sync_state: state });
}

/** Conflict: send my values again, now based on the server's version. The server applies them. */
export async function keepMine(store, item) {
  const version = item.result.row_version;
  await store.enqueue({ op_id: uuid(), entity: item.entity, uuid: item.uuid, action: item.action, base_version: version, payload: item.payload });
  await tableOf(store, item.entity).update(item.uuid, { row_version: version });
  await store.removeAttention([item.id]);
  await settleRowState(store, item);
}

/** Conflict: take the server's value for each field that clashed. Nothing is sent. */
export async function keepServer(store, item) {
  const row = await readRow(store, item);
  if (row) {
    const patch = Object.fromEntries((item.result.conflicts || []).map((c) => [c.field, c.server]));
    await writeRow(store, item, { ...row, ...patch, row_version: item.result.row_version ?? row.row_version, sync_state: 'synced' });
  }
  await store.removeAttention([item.id]);
  await settleRowState(store, item);
}

/**
 * Rejected create: the record never reached the server, so the unsent local copy is dropped.
 * Rejected edit: the local copy goes back to what the server has on the next pull, so the item is just cleared.
 */
export async function dismissRejected(store, item) {
  await store.removeAttention([item.id]);
  if (item.action === 'create') {
    if (item.entity === 'household') {
      const kids = await store.db.residents.where('household_uuid').equals(item.uuid).toArray();
      await store.db.conditions.where('resident_uuid').anyOf(kids.map((k) => k.uuid)).delete();
      await store.db.residents.bulkDelete(kids.map((k) => k.uuid));
    } else {
      await store.db.conditions.where('resident_uuid').equals(item.uuid).delete();
    }
    await tableOf(store, item.entity).delete(item.uuid);
  } else {
    await settleRowState(store, item);
  }
}

/** Fuzzy duplicate flag: the BHW has looked and the record stays. */
export async function acknowledge(store, item) {
  await store.removeAttention([item.id]);
}
