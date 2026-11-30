// Sync worker (BUILD_PLAN.md 7.4, 7.5, 7.6): push the outbox in batches of 50, then pull changes.
// Runs on app open, on the browser online event, every 2 minutes, and from "Sync now".
// Background Sync (Chrome on Android) is not wired yet, so these four triggers cover every browser.

const BATCH = 50;
const PULL_LIMIT = 200;
const LOOKUPS_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const INTERVAL_MS = 2 * 60 * 1000;

export class SyncEngine {
  /** @param {{ store, api, isOnline?, now?, batchSize?, label? }} deps  api(endpoint, options) throws errors with .status and .code */
  constructor({ store, api, isOnline = () => navigator.onLine, now = () => Date.now(), batchSize = BATCH, label = '' }) {
    Object.assign(this, { store, api, isOnline, now, batchSize, label });
    this.state = { phase: 'idle', pending: 0, attention: 0, lastSyncAt: null, error: null };
    this.listeners = new Set();
    this.running = null;
    this.timer = null;
    this.onOnline = () => this.run();
  }

  subscribe(fn) { this.listeners.add(fn); fn(this.state); return () => this.listeners.delete(fn); }
  #set(patch) { this.state = { ...this.state, ...patch }; this.listeners.forEach((fn) => fn(this.state)); }

  /** Re-read the counts after the app queues a change. */
  async refresh() {
    if (!this.store.db.isOpen()) return;
    this.#set({ pending: await this.store.outboxCount(), attention: await this.store.attentionCount(), lastSyncAt: (await this.store.getMeta('last_sync_at')) ?? null });
  }

  /** Single flight: a second call while one is running shares the same run. */
  run() {
    if (!this.running) this.running = this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  async #run() {
    if (this.state.phase === 'revoked') return;
    if (!this.store.unlocked) { this.#set({ phase: 'locked' }); return; }
    if (!this.isOnline()) { this.#set({ phase: 'offline' }); await this.refresh(); return; }
    this.#set({ phase: 'syncing', error: null });
    try {
      const deviceId = await this.ensureDevice();
      await this.refreshLookups();
      await this.push(deviceId);
      await this.pull(deviceId);
      await this.store.setMeta('last_sync_at', this.now());
      this.#set({ phase: 'idle' });
    } catch (err) {
      if (err.code === 'device_revoked') { await this.store.wipe(); this.#set({ phase: 'revoked', error: err.message }); }
      else this.#set({ phase: 'error', error: err.message || 'Sync failed.' });
    } finally {
      await this.refresh();
    }
  }

  /** The phone's own id is saved before registering, so a retry registers the same device. */
  async ensureDevice() {
    let id = await this.store.getMeta('device_id');
    if (!id) { id = crypto.randomUUID(); await this.store.setMeta('device_id', id); }
    if (!(await this.store.getMeta('device_registered'))) {
      await this.api('/api/devices', { method: 'POST', body: JSON.stringify({ id, label: this.label }) });
      await this.store.setMeta('device_registered', true);
    }
    return id;
  }

  async refreshLookups() {
    const at = await this.store.getMeta('lookups_at');
    if (at && this.now() - at < LOOKUPS_MAX_AGE_MS && Object.keys(await this.store.getLookups()).length) return;
    await this.store.putLookups(await this.api('/api/lookups'));
    await this.store.setMeta('lookups_at', this.now());
  }

  async push(deviceId) {
    for (;;) {
      const rows = this.#nextBatch(await this.store.listOutbox());
      if (!rows.length) return;
      const res = await this.api('/api/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          device_id: deviceId,
          ops: rows.map((r) => ({ op_id: r.op_id, entity: r.entity, uuid: r.uuid, action: r.action, payload: r.payload, ...(r.base_version ? { base_version: r.base_version } : {}), ...(r.group_id ? { group_id: r.group_id } : {}) })),
        }),
      });
      const byId = new Map(res.results.map((r) => [r.op_id, r]));
      for (const row of rows) {
        const result = byId.get(row.op_id);
        if (!result) throw new Error('The server did not answer every op.');
        await this.#settle(row, result);
        await this.store.removeOutbox([row.id]);
      }
    }
  }

  /** Up to batchSize ops, in order. The ops of one visit (same group_id) always travel together, so the server can apply them as one. */
  #nextBatch(outbox) {
    const batch = [];
    for (let i = 0; i < outbox.length;) {
      const gid = outbox[i].group_id;
      let j = i + 1;
      if (gid) while (j < outbox.length && outbox[j].group_id === gid) j += 1;
      if (batch.length && batch.length + (j - i) > this.batchSize) break;
      batch.push(...outbox.slice(i, j));
      i = j;
    }
    return batch;
  }

  /** Apply one op result to the local copy. Applied and replayed ops finish; conflicts and rejects go to Needs attention. */
  async #settle(row, result) {
    const table = { household: this.store.db.households, visit: this.store.db.household_visits }[row.entity] ?? this.store.db.residents;
    const final = result.status === 'duplicate_op' ? result.result : result;
    if (final.status === 'applied') {
      const patch = row.entity === 'visit' ? {} : { row_version: final.row_version };
      if (row.entity === 'household' && final.household_no) patch.household_no = final.household_no;
      const stillQueued = (await this.store.db.outbox.toArray()).some((o) => o.uuid === row.uuid && o.id !== row.id); // plain fields only, no decrypting
      patch.sync_state = stillQueued ? 'saved' : 'synced';
      if (await table.get(row.uuid)) await table.update(row.uuid, patch);
      if (final.possible_duplicates?.length) {
        await this.store.addAttention({ ...row, kind: 'possible_duplicate', status: 'applied', result: final });
      }
      return;
    }
    await this.store.addAttention({ op_id: row.op_id, entity: row.entity, uuid: row.uuid, action: row.action, kind: final.status, status: final.status, payload: row.payload, result: final });
    if (await table.get(row.uuid)) await table.update(row.uuid, { sync_state: 'conflict' });
  }

  async pull(deviceId) {
    let cursor = (await this.store.getMeta('last_pull_cursor')) ?? 0;
    for (;;) {
      const qs = new URLSearchParams({ device_id: deviceId, since: String(cursor), limit: String(PULL_LIMIT) });
      const res = await this.api(`/api/sync/pull?${qs}`);
      const keep = async (table, uuid) => { const local = await table.get(uuid); return local && local.sync_state !== 'synced'; }; // never overwrite unsent edits
      for (const h of res.households) {
        if (!(await keep(this.store.db.households, h.uuid))) await this.store.putHousehold({ ...h, sync_state: 'synced' });
      }
      for (const r of res.residents) {
        if (!(await keep(this.store.db.residents, r.uuid))) await this.store.putResident({ ...r, sync_state: 'synced' });
      }
      if (res.rounds?.length) await this.store.putRounds(res.rounds);
      for (const v of res.visits ?? []) {
        if (!(await keep(this.store.db.household_visits, v.uuid))) await this.store.putVisit({ ...v, sync_state: 'synced' });
      }
      cursor = res.cursor;
      await this.store.setMeta('last_pull_cursor', cursor);
      if (!res.has_more) return;
    }
  }

  /** Automatic triggers: now, when the browser comes online, and every 2 minutes. */
  startAuto() {
    this.stopAuto();
    window.addEventListener('online', this.onOnline);
    this.timer = window.setInterval(() => this.run(), INTERVAL_MS);
    return this.run();
  }

  stopAuto() {
    window.removeEventListener('online', this.onOnline);
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
  }
}
