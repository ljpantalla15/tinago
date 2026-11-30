import 'fake-indexeddb/auto';
import { test, expect, afterEach } from 'vitest';
import { deriveKey, encryptJson, decryptJson, randomBytes, DecryptError, WrongPinError } from '../db/crypto.js';
import { LocalStore, LockedError } from '../db/store.js';

const ITER = 1000; // low for tests; the app uses 310,000
let n = 0;
const stores = [];
const fresh = (name = `t${++n}`) => { const s = new LocalStore({ name, iterations: ITER }); stores.push(s); return s; };
afterEach(() => { stores.splice(0).forEach((s) => s.close()); });

const household = { uuid: 'h-1', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', row_version: 1, is_active: true, updated_at: '2026-11-03T00:00:00Z', address_line: 'Riverside St.', reviewed_by_name: 'Maria Santos, RM', water_source_code: 'LV3' };
const resident = {
  uuid: 'r-1', household_uuid: 'h-1', row_version: 1, is_active: true, updated_at: '2026-11-03T00:00:00Z',
  last_name: 'Dela Cruz', first_name: 'Maria', middle_name: 'Santos', birth_date: '1985-04-12', sex: 'F', philhealth_id: '012345678901',
  occupation: 'Vendor', medical_conditions: [{ condition_code: 'HPN', other_specify: null }, { condition_code: 'OTH', other_specify: 'Asthma' }],
};

// ---- crypto ----
test('key derivation: same PIN and salt give a key that decrypts, a different PIN does not', async () => {
  const salt = randomBytes(16);
  const k1 = await deriveKey('123456', salt, ITER);
  const k2 = await deriveKey('123456', salt, ITER);
  const wrong = await deriveKey('654321', salt, ITER);
  const blob = await encryptJson(k1, { a: 1 });
  expect(await decryptJson(k2, blob)).toEqual({ a: 1 });
  await expect(decryptJson(wrong, blob)).rejects.toBeInstanceOf(DecryptError);
  const otherSalt = await deriveKey('123456', randomBytes(16), ITER);
  await expect(decryptJson(otherSalt, blob)).rejects.toBeInstanceOf(DecryptError);
});

test('every encryption uses a new IV, so equal values give different ciphertext', async () => {
  const key = await deriveKey('123456', randomBytes(16), ITER);
  const a = await encryptJson(key, { name: 'Maria' });
  const b = await encryptJson(key, { name: 'Maria' });
  expect(a.iv.length).toBe(12);
  expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
  expect(Buffer.from(a.ct).equals(Buffer.from(b.ct))).toBe(false);
});

test('AES-GCM detects tampering', async () => {
  const key = await deriveKey('123456', randomBytes(16), ITER);
  const blob = await encryptJson(key, { name: 'Maria' });
  const bad = { iv: blob.iv, ct: blob.ct.slice() };
  bad.ct[0] ^= 1;
  await expect(decryptJson(key, bad)).rejects.toBeInstanceOf(DecryptError);
});

// ---- PIN ----
test('setPin needs exactly 6 digits and stores no PIN or key', async () => {
  const s = fresh();
  await expect(s.setPin('12345')).rejects.toThrow('6 digits');
  await expect(s.setPin('12345a')).rejects.toThrow('6 digits');
  expect(await s.hasPin()).toBe(false);
  await s.setPin('123456');
  expect(await s.hasPin()).toBe(true);
  expect(s.unlocked).toBe(true);
  const meta = await s.db.meta.toArray();
  expect(JSON.stringify(meta)).not.toContain('123456');
  expect(meta.map((m) => m.key).sort()).toEqual(['kdf_iterations', 'kdf_salt', 'verifier']);
});

test('unlock accepts the right PIN and refuses a wrong one', async () => {
  const name = 'pin-test';
  const a = fresh(name);
  await a.setPin('123456');
  a.lock();
  expect(a.unlocked).toBe(false);
  await expect(a.unlock('000000')).rejects.toBeInstanceOf(WrongPinError);
  expect(a.unlocked).toBe(false);
  await a.unlock('123456');
  expect(a.unlocked).toBe(true);
});

test('a new session with the same database unlocks with the same PIN', async () => {
  const name = 'reopen';
  const a = fresh(name);
  await a.setPin('246810');
  await a.putHousehold(household);
  a.close();
  const b = fresh(name);
  expect(await b.hasPin()).toBe(true);
  await b.unlock('246810');
  expect((await b.getHousehold('h-1')).address_line).toBe('Riverside St.');
});

// ---- encrypted records ----
test('locked store refuses reads and writes', async () => {
  const s = fresh();
  await expect(s.putHousehold(household)).rejects.toBeInstanceOf(LockedError);
  await expect(s.listResidents()).rejects.toBeInstanceOf(LockedError);
  await expect(s.enqueue({ op_id: 'x', entity: 'resident', uuid: 'r', action: 'update', payload: {} })).rejects.toBeInstanceOf(LockedError);
});

test('household round trip, and personal fields are not stored in plain text', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.putHousehold(household);
  expect(await s.getHousehold('h-1')).toMatchObject({ ...household, sync_state: 'synced' });
  const raw = await s.db.households.get('h-1');
  expect(raw.zone_id).toBe(1); // plain, needed for the purok index
  expect(raw.household_no).toBe('202611-BHCT-00012');
  expect(raw.address_line).toBeUndefined();
  expect(JSON.stringify(raw)).not.toContain('Riverside');
  expect(JSON.stringify(raw)).not.toContain('Maria Santos');
});

test('resident round trip with conditions, and nothing personal is in plain fields', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.putResident(resident);
  const back = await s.getResident('r-1');
  expect(back).toMatchObject({ last_name: 'Dela Cruz', first_name: 'Maria', birth_date: '1985-04-12', philhealth_id: '012345678901', sync_state: 'synced' });
  expect(back.medical_conditions).toEqual(expect.arrayContaining(resident.medical_conditions));

  const raw = await s.db.residents.get('r-1');
  expect(Object.keys(raw).sort()).toEqual(['enc', 'household_uuid', 'is_active', 'row_version', 'sync_state', 'updated_at', 'uuid']);
  const text = JSON.stringify(raw);
  for (const secret of ['Dela Cruz', 'Maria', '1985', '012345678901', 'Vendor']) expect(text).not.toContain(secret);
  const conds = await s.db.conditions.toArray();
  expect(JSON.stringify(conds)).not.toContain('Asthma');
});

test('saving a resident again replaces their conditions', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.putResident(resident);
  await s.putResident({ ...resident, row_version: 2, medical_conditions: [{ condition_code: 'DM', other_specify: null }] });
  const back = await s.getResident('r-1');
  expect(back.row_version).toBe(2);
  expect(back.medical_conditions).toEqual([{ condition_code: 'DM', other_specify: null }]);
  expect(await s.db.conditions.count()).toBe(1);
});

test('residentsOf and the lists return decrypted rows, and unknown ids return undefined', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.putHousehold(household);
  await s.putResident(resident);
  await s.putResident({ ...resident, uuid: 'r-2', household_uuid: 'h-2', first_name: 'Other', medical_conditions: [] });
  expect((await s.residentsOf('h-1')).map((r) => r.first_name)).toEqual(['Maria']);
  expect((await s.listResidents()).length).toBe(2);
  expect((await s.listHouseholds()).length).toBe(1);
  expect(await s.getResident('nope')).toBeUndefined();
});

test('the wrong key cannot read stored rows', async () => {
  const name = 'wrongkey';
  const a = fresh(name);
  await a.setPin('123456');
  await a.putResident(resident);
  const b = fresh(name);
  b.key = await deriveKey('999999', await b.getMeta('kdf_salt'), ITER);
  await expect(b.getResident('r-1')).rejects.toBeInstanceOf(DecryptError);
});

// ---- lookups, outbox, meta, wipe ----
test('lookups and meta are stored in plain, and survive without a PIN', async () => {
  const s = fresh();
  await s.putLookups({ education_levels: [{ code: 'HG' }], sexes: [{ code: 'M' }] });
  expect((await s.getLookups()).education_levels).toEqual([{ code: 'HG' }]);
  await s.setMeta('last_pull_cursor', 42);
  expect(await s.getMeta('last_pull_cursor')).toBe(42);
});

test('outbox keeps order, encrypts the payload, and removes by id', async () => {
  const s = fresh();
  await s.setPin('123456');
  const id1 = await s.enqueue({ op_id: 'o1', entity: 'resident', uuid: 'r-1', action: 'update', base_version: 3, payload: { occupation: 'Mason' } });
  await s.enqueue({ op_id: 'o2', entity: 'resident', uuid: 'r-1', action: 'deactivate', payload: { reason: 'Moved away' } });
  const raw = await s.db.outbox.toArray();
  expect(JSON.stringify(raw)).not.toContain('Mason');
  expect(JSON.stringify(raw)).not.toContain('Moved away');
  const list = await s.listOutbox();
  expect(list.map((o) => o.op_id)).toEqual(['o1', 'o2']);
  expect(list[0]).toMatchObject({ base_version: 3, payload: { occupation: 'Mason' } });
  expect(list[1].base_version).toBeNull();
  expect(await s.outboxCount()).toBe(2);
  await s.removeOutbox([id1]);
  expect((await s.listOutbox()).map((o) => o.op_id)).toEqual(['o2']);
});

test('wipe removes every table and locks the store', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.putHousehold(household);
  await s.putResident(resident);
  await s.enqueue({ op_id: 'o1', entity: 'resident', uuid: 'r-1', action: 'update', base_version: 1, payload: { a: 1 } });
  await s.putLookups({ x: [] });
  await s.setMeta('device_id', 'd1');
  await s.wipe();
  expect(s.unlocked).toBe(false);
  for (const t of s.db.tables) expect(await t.count()).toBe(0);
  expect(await s.hasPin()).toBe(false);
});

// ---- T23: wrong PINs, 7-day limit, wipe ----
test('5 wrong PINs wipe the readable data and keep the unsent changes locked', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.commitChange({ households: [household], residents: [resident], ops: [{ op_id: 'o1', entity: 'resident', uuid: 'r-1', action: 'update', base_version: 1, payload: { occupation: 'Cook' } }] });
  s.lock();
  for (let i = 4; i >= 1; i -= 1) {
    const err = await s.unlock('000000').catch((e) => e);
    expect(err.name).toBe('WrongPinError');
    expect(err.left).toBe(i);
  }
  expect((await s.unlock('000000').catch((e) => e)).name).toBe('SealedError');
  expect(await s.db.households.count()).toBe(0);
  expect(await s.db.residents.count()).toBe(0);
  expect(await s.db.conditions.count()).toBe(0);
  expect(await s.outboxCount()).toBe(1);
  expect(await s.isSealed()).toBe(true);
  expect((await s.unlock('123456').catch((e) => e)).name).toBe('SealedError'); // even the right PIN waits for an online login
  await s.recordOnlineLogin();
  await s.unlock('123456');
  expect((await s.listOutbox())[0].payload).toEqual({ occupation: 'Cook' });
});

test('a right PIN resets the wrong-PIN count', async () => {
  const s = fresh();
  await s.setPin('123456');
  s.lock();
  for (let i = 0; i < 4; i += 1) await s.unlock('000000').catch(() => {});
  await s.unlock('123456');
  s.lock();
  for (let i = 0; i < 4; i += 1) await s.unlock('000000').catch(() => {});
  expect(await s.isSealed()).toBe(false);
});

test('offline use ends 7 days after the last online login', async () => {
  const s = fresh();
  await s.setPin('123456');
  expect(await s.offlineExpired()).toBe(false); // no record yet
  const t = Date.now();
  await s.recordOnlineLogin(t);
  expect(await s.offlineExpired(t + 6.9 * 86400000)).toBe(false);
  expect(await s.offlineExpired(t + 7.1 * 86400000)).toBe(true);
});

test('wipe removes everything, including the outbox', async () => {
  const s = fresh();
  await s.setPin('123456');
  await s.commitChange({ households: [household], ops: [{ op_id: 'o1', entity: 'household', uuid: 'h-1', action: 'create', payload: {} }] });
  await s.wipe();
  expect(await s.db.households.count()).toBe(0);
  expect(await s.outboxCount()).toBe(0);
  expect(await s.hasPin()).toBe(false);
});
