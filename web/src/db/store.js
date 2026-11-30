import Dexie from 'dexie';
import {
  PBKDF2_ITERATIONS, PIN_RE, WrongPinError, randomBytes, deriveKey, encryptJson, decryptJson,
} from './crypto.js';

// Local database on the phone (BUILD_PLAN.md 7.1 and 7.9).
// Tables: households, residents, conditions, lookups, outbox, meta.
// Fields that identify or describe a person are encrypted with AES-GCM under a key derived from the PIN.
// Plain fields are only what the app must index or show before unlock: ids, versions, flags, purok, household number.
//
// Known limit: conditions are keyed by [resident_uuid+code] as the plan says, so a condition code is readable
// in the key. The text of the condition and everything else about the resident stays encrypted.

export const HOUSEHOLD_PLAIN = ['uuid', 'zone_id', 'household_no', 'date_of_visit', 'row_version', 'is_active', 'updated_at'];
export const VISIT_PLAIN = ['uuid', 'round_uuid', 'household_uuid', 'outcome', 'date_of_visit', 'updated_at'];
export const RESIDENT_PLAIN = ['uuid', 'household_uuid', 'row_version', 'is_active', 'updated_at'];

export function openLocalDb(name = 'bhc-local') {
  const db = new Dexie(name);
  db.version(1).stores({
    households: 'uuid, zone_id, household_no',
    residents: 'uuid, household_uuid',
    conditions: '[resident_uuid+code], resident_uuid',
    lookups: 'name',
    outbox: '++id, op_id',
    meta: 'key',
  });
  // v2: records the sync worker could not apply (conflicts, rejected ops, duplicate flags) for the Needs attention screen.
  db.version(2).stores({ attention: '++id, op_id, uuid' });
  // v3: visit rounds and household visits (BUILD_PLAN.md 8.6). The outbox keeps a plain group_id, so one visit's ops are never split.
  db.version(3).stores({
    visit_rounds: 'uuid',
    household_visits: 'uuid, round_uuid, household_uuid, [round_uuid+household_uuid]',
  });
  return db;
}

const split = (obj, plainKeys) => {
  const plain = {};
  const secret = {};
  for (const [k, v] of Object.entries(obj)) (plainKeys.includes(k) ? plain : secret)[k] = v;
  return { plain, secret };
};

export const MAX_WRONG_PINS = 5;
export const OFFLINE_DAYS = 7;

export class SealedError extends Error {
  constructor() {
    super('Too many wrong PINs. The data on this phone was removed. Log in again online.');
    this.name = 'SealedError';
  }
}

export class LockedError extends Error {
  constructor() {
    super('The local database is locked. Enter the PIN.');
    this.name = 'LockedError';
  }
}

export class LocalStore {
  /** @param {{ name?: string, iterations?: number }} opts  iterations is lowered in tests only */
  constructor({ name = 'bhc-local', iterations = PBKDF2_ITERATIONS } = {}) {
    this.db = openLocalDb(name);
    this.iterations = iterations;
    this.key = null; // lives in memory only; locking or closing the app drops it
  }

  get unlocked() { return this.key !== null; }

  #need() {
    if (!this.key) throw new LockedError();
    return this.key;
  }

  // ---- meta (plain) ----
  async getMeta(key) { return (await this.db.meta.get(key))?.value; }
  async setMeta(key, value) { await this.db.meta.put({ key, value }); }

  // ---- PIN ----
  async hasPin() { return Boolean(await this.getMeta('verifier')); }

  /** First use on this device: choose the PIN. Stores a salt and a verifier, never the PIN or the key. */
  async setPin(pin) {
    if (!PIN_RE.test(pin)) throw new Error('The PIN must be exactly 6 digits.');
    const salt = randomBytes(16);
    const key = await deriveKey(pin, salt, this.iterations);
    const verifier = await encryptJson(key, 'bhc-ok'); // Web Crypto work stays outside the Dexie transaction
    await this.db.meta.bulkPut([
      { key: 'kdf_salt', value: salt },
      { key: 'kdf_iterations', value: this.iterations },
      { key: 'verifier', value: verifier },
    ]);
    this.key = key;
  }

  /** Throws WrongPinError when the PIN does not open the verifier. Counting wrong tries is T23's job. */
  async unlock(pin) {
    const [salt, iterations, verifier] = await Promise.all([this.getMeta('kdf_salt'), this.getMeta('kdf_iterations'), this.getMeta('verifier')]);
    if (!verifier) throw new Error('No PIN is set on this device.');
    if (await this.getMeta('sealed')) throw new SealedError();
    const key = await deriveKey(String(pin), salt, iterations);
    try {
      if ((await decryptJson(key, verifier)) !== 'bhc-ok') throw new WrongPinError();
    } catch {
      const tries = ((await this.getMeta('wrong_pins')) ?? 0) + 1;
      if (tries >= MAX_WRONG_PINS) {
        await this.wipe({ keepOutbox: true });
        throw new SealedError();
      }
      await this.setMeta('wrong_pins', tries);
      throw new WrongPinError(MAX_WRONG_PINS - tries);
    }
    await this.setMeta('wrong_pins', 0);
    this.key = key;
  }

  /** An online login proves who the person is: it renews the 7 days of offline use and lets the PIN be tried again. */
  async recordOnlineLogin(now = Date.now()) {
    await this.db.meta.bulkPut([{ key: 'last_online_login_at', value: now }, { key: 'wrong_pins', value: 0 }]);
    await this.db.meta.delete('sealed');
  }

  /** True when the last online login is older than 7 days. A phone with no record yet is not expired. */
  async offlineExpired(now = Date.now()) {
    const at = await this.getMeta('last_online_login_at');
    return at !== undefined && now - at > OFFLINE_DAYS * 86400000;
  }

  async isSealed() { return Boolean(await this.getMeta('sealed')); }

  lock() { this.key = null; }

  // ---- writes ----
  async #prepHousehold(h) {
    const { sync_state: syncState, ...rest } = h; // sync_state is a plain field of its own, never part of the encrypted blob
    const { plain, secret } = split(rest, HOUSEHOLD_PLAIN);
    return { ...plain, sync_state: syncState ?? 'synced', enc: await encryptJson(this.#need(), secret) };
  }

  async #prepResident(r) {
    const key = this.#need();
    const { medical_conditions: conditions = [], sync_state: syncState, ...rest } = r;
    const { plain, secret } = split(rest, RESIDENT_PLAIN);
    const row = { ...plain, sync_state: syncState ?? 'synced', enc: await encryptJson(key, secret) };
    const condRows = await Promise.all(conditions.map(async (c) => ({
      resident_uuid: r.uuid, code: c.condition_code, enc: await encryptJson(key, { other_specify: c.other_specify ?? null }),
    })));
    return { row, condRows, uuid: r.uuid };
  }

  async #prepOp({ op_id, entity, uuid, action, base_version, payload, group_id }) {
    return { op_id, entity, uuid, action, base_version: base_version ?? null, ...(group_id ? { group_id } : {}), created_at: Date.now(), enc: await encryptJson(this.#need(), payload ?? {}) };
  }

  async #prepVisit(v) {
    const { sync_state: syncState, ...rest } = v;
    const { plain, secret } = split(rest, VISIT_PLAIN);
    return { ...plain, sync_state: syncState ?? 'synced', enc: await encryptJson(this.#need(), secret) };
  }

  /**
   * Saves household rows, resident rows (with conditions), and outbox ops in ONE transaction, so a change
   * and its op are never saved apart (BUILD_PLAN.md 7.4 step 1). Encryption runs first, outside the transaction.
   */
  async commitChange({ households = [], residents = [], visits = [], ops = [] }) {
    const hh = await Promise.all(households.map((h) => this.#prepHousehold(h)));
    const rr = await Promise.all(residents.map((r) => this.#prepResident(r)));
    const vv = await Promise.all(visits.map((v) => this.#prepVisit(v)));
    const oo = await Promise.all(ops.map((o) => this.#prepOp(o)));
    await this.db.transaction('rw', this.db.households, this.db.residents, this.db.conditions, this.db.household_visits, this.db.outbox, async () => {
      if (hh.length) await this.db.households.bulkPut(hh);
      if (vv.length) await this.db.household_visits.bulkPut(vv);
      for (const { row, condRows, uuid } of rr) {
        await this.db.residents.put(row);
        await this.db.conditions.where('resident_uuid').equals(uuid).delete();
        if (condRows.length) await this.db.conditions.bulkPut(condRows);
      }
      if (oo.length) await this.db.outbox.bulkAdd(oo);
    });
  }

  putHousehold(h) { return this.commitChange({ households: [h] }); }
  putResident(r) { return this.commitChange({ residents: [r] }); }

  // ---- households ----
  async #openHousehold(row) {
    const secret = await decryptJson(this.#need(), row.enc);
    const { enc, ...plain } = row;
    return { ...secret, ...plain };
  }

  async getHousehold(uuid) {
    const row = await this.db.households.get(uuid);
    return row ? this.#openHousehold(row) : undefined;
  }

  async listHouseholds() {
    this.#need();
    return Promise.all((await this.db.households.toArray()).map((r) => this.#openHousehold(r)));
  }

  // ---- residents and conditions ----
  // ---- residents and conditions ----
  async #openResident(row) {
    const key = this.#need();
    const secret = await decryptJson(key, row.enc);
    const condRows = await this.db.conditions.where('resident_uuid').equals(row.uuid).toArray();
    const medical_conditions = await Promise.all(condRows.map(async (c) => ({
      condition_code: c.code, other_specify: (await decryptJson(key, c.enc)).other_specify,
    })));
    const { enc, ...plain } = row;
    return { ...secret, ...plain, medical_conditions };
  }

  async getResident(uuid) {
    const row = await this.db.residents.get(uuid);
    return row ? this.#openResident(row) : undefined;
  }

  async residentsOf(householdUuid) {
    this.#need();
    return Promise.all((await this.db.residents.where('household_uuid').equals(householdUuid).toArray()).map((r) => this.#openResident(r)));
  }

  async listResidents() {
    this.#need();
    return Promise.all((await this.db.residents.toArray()).map((r) => this.#openResident(r)));
  }

  // ---- rounds (public facts about the sweep, plain) and visits (notes and snapshot are personal, so encrypted) ----
  async putRounds(rounds) { await this.db.visit_rounds.bulkPut(rounds); }
  async listRounds() { return this.db.visit_rounds.toArray(); }
  /** The round a BHW works in now: the open one covering the given purok. */
  async openRoundFor(zoneIds) {
    return (await this.db.visit_rounds.toArray()).find((r) => r.status === 'OPEN' && r.zone_ids.some((z) => zoneIds.includes(z)));
  }

  async #openVisit(row) {
    const secret = await decryptJson(this.#need(), row.enc);
    const { enc, ...plain } = row;
    return { ...secret, ...plain };
  }

  async getVisit(roundUuid, householdUuid) {
    const row = await this.db.household_visits.get({ round_uuid: roundUuid, household_uuid: householdUuid });
    return row ? this.#openVisit(row) : undefined;
  }

  async getVisitByUuid(uuid) {
    const row = await this.db.household_visits.get(uuid);
    return row ? this.#openVisit(row) : undefined;
  }

  async listVisits(roundUuid) {
    this.#need();
    return Promise.all((await this.db.household_visits.where('round_uuid').equals(roundUuid).toArray()).map((r) => this.#openVisit(r)));
  }

  putVisit(v) { return this.commitChange({ visits: [v] }); }

  // ---- lookups (public code lists, plain) ----
  async putLookups(lookups) {
    await this.db.lookups.bulkPut(Object.entries(lookups).map(([name, value]) => ({ name, value })));
  }

  async getLookups() {
    return Object.fromEntries((await this.db.lookups.toArray()).map((r) => [r.name, r.value]));
  }

  // ---- outbox (payloads are personal data, so encrypted) ----
  async enqueue(op) { return this.db.outbox.add(await this.#prepOp(op)); }

  async listOutbox() {
    const key = this.#need();
    const rows = await this.db.outbox.orderBy('id').toArray();
    return Promise.all(rows.map(async ({ enc, ...r }) => ({ ...r, payload: await decryptJson(key, enc) })));
  }

  // ---- needs attention (conflicts, rejected ops, duplicate flags) ----
  async addAttention({ op_id, entity, uuid, action, kind, status, payload, result }) {
    const enc = await encryptJson(this.#need(), { payload: payload ?? {}, result: result ?? {} });
    return this.db.attention.add({ op_id, entity, uuid, action, kind, status, created_at: Date.now(), enc });
  }

  async listAttention() {
    const key = this.#need();
    const rows = await this.db.attention.orderBy('id').toArray();
    return Promise.all(rows.map(async ({ enc, ...r }) => ({ ...r, ...(await decryptJson(key, enc)) })));
  }

  async attentionCount() { return this.db.attention.count(); }
  async removeAttention(ids) { await this.db.attention.bulkDelete(ids); }

  async outboxCount() { return this.db.outbox.count(); }
  async removeOutbox(ids) { await this.db.outbox.bulkDelete(ids); }

  // ---- wipe ----
  /** Removes every row in every table and drops the key. Used by logout-with-wipe, 5 wrong PINs, and revoke (T23). */
  async wipe({ keepOutbox = false } = {}) {
    this.lock();
    if (!keepOutbox) {
      await this.db.transaction('rw', this.db.tables, () => Promise.all(this.db.tables.map((t) => t.clear())));
      return;
    }
    // After 5 wrong PINs: everything readable goes. Unsent changes stay encrypted under the PIN and upload after an online login.
    const KEEP_META = ['kdf_salt', 'kdf_iterations', 'verifier', 'device_id', 'device_registered', 'user_id'];
    await this.db.transaction('rw', this.db.tables, async () => {
      const kept = (await this.db.meta.toArray()).filter((m) => KEEP_META.includes(m.key));
      await Promise.all(this.db.tables.filter((t) => t.name !== 'outbox').map((t) => t.clear()));
      await this.db.meta.bulkPut([...kept, { key: 'sealed', value: true }, { key: 'wrong_pins', value: 0 }]);
    });
  }

  close() { this.lock(); this.db.close(); }
}
