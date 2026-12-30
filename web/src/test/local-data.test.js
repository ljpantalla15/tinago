import { test, expect } from 'vitest';
import { householdSummaries, filterSummaries, masterlistRows, masterlistCounts, residentView, findLocalDuplicate, searchResidents } from '../sync/localData.js';

const AS_OF = '2026-11-30';
const hh = (uuid, zone, no, visit, extra = {}) => ({ uuid, zone_id: zone, household_no: no, date_of_visit: visit, is_active: true, sync_state: 'synced', ...extra });
const res = (uuid, h, first, birth, extra = {}) => ({ uuid, household_uuid: h, last_name: 'Reyes', first_name: first, birth_date: birth, relation_to_head: 'OTHER', sex: 'F', is_active: true, is_pregnant: false, is_pwd: false, ...extra });

const households = [hh('h1', 1, '202611-BHCT-00001', '2026-11-01'), hh('h2', 2, 'PENDING-ab12cd34', '2026-11-20', { sync_state: 'saved' }), hh('h3', 1, '202611-BHCT-00003', '2026-11-10', { is_active: false })];
const residents = [
  res('a', 'h1', 'Antonio', '1958-08-30', { relation_to_head: 'HEAD', sex: 'M' }),
  res('b', 'h1', 'Luisa', '1961-10-30'),
  res('c', 'h1', 'Jose', '2023-08-01'),
  res('d', 'h2', 'Bea', '2000-01-01', { relation_to_head: 'HEAD', is_pregnant: true }),
  res('e', 'h2', 'Old', '1990-01-01', { is_active: false }),
  res('f', 'h3', 'Gone', '1950-01-01'),
  res('g', 'h2', 'Pia', '1999-01-01', { is_pwd: true, disability_type_code: 'VISUAL' }),
];

test('residentView adds age fields, household number, zone, and the disability label', () => {
  const v = residentView(residents[0], households[0], AS_OF);
  expect(v).toMatchObject({ id: 'a', household_id: 'h1', age_years: 68, age_months: 3, age_risk_group: 'SC', household_no: '202611-BHCT-00001', zone_id: 1, zone_name: 'Zone 1' });
  expect(residentView(residents[6], households[1], AS_OF).disability_type).toBe('Visual disability');
});

test('household summaries: active only, head and member count, newest visit first, sync state kept', () => {
  const s = householdSummaries(households, residents);
  expect(s.map((x) => x.uuid)).toEqual(['h2', 'h1']);
  expect(s[0]).toMatchObject({ household_no: 'PENDING-ab12cd34', member_count: 2, head_name: 'Reyes, Bea', sync_state: 'saved', zone_name: 'Zone 2' });
  expect(s[1]).toMatchObject({ member_count: 3, head_name: 'Reyes, Antonio', sync_state: 'synced' });
});

test('search finds a member name, a household number, and a pending label; purok narrows', () => {
  const s = householdSummaries(households, residents);
  expect(filterSummaries(s, { q: 'luisa' }).map((x) => x.uuid)).toEqual(['h1']);
  expect(filterSummaries(s, { q: '00001' }).map((x) => x.uuid)).toEqual(['h1']);
  expect(filterSummaries(s, { q: 'pending-ab' }).map((x) => x.uuid)).toEqual(['h2']);
  expect(filterSummaries(s, { zoneId: '2' }).map((x) => x.uuid)).toEqual(['h2']);
  expect(filterSummaries(s, { q: 'zzz' })).toEqual([]);
  expect(filterSummaries(s, {}).length).toBe(2);
});

test('masterlist rules match the shared module, skip inactive rows and households, and filter by purok', () => {
  const ids = (cat, o) => masterlistRows(cat, residents, households, { asOf: AS_OF, ...o }).map((r) => r.uuid).sort();
  expect(ids('SENIOR_CITIZEN')).toEqual(['a', 'b']);
  expect(ids('UNDER_FIVE')).toEqual(['c']);
  expect(ids('PREGNANT')).toEqual(['d']);
  expect(ids('PWD')).toEqual(['g']);
  expect(ids('ALL_RESIDENTS')).toEqual(['a', 'b', 'c', 'd', 'g']);
  expect(ids('ALL_RESIDENTS', { zoneId: '2' })).toEqual(['d', 'g']);
  expect(ids('SENIOR_CITIZEN', { zoneId: '2' })).toEqual([]);
});

test('counts cover every list and all residents', () => {
  expect(masterlistCounts(residents, households, { asOf: AS_OF })).toEqual({ SENIOR_CITIZEN: 2, UNDER_FIVE: 1, PREGNANT: 1, PWD: 1, ALL_RESIDENTS: 5 });
});

test('findLocalDuplicate: exact name and birth date among active residents, ignoring case and spacing', () => {
  expect(findLocalDuplicate(residents, { last_name: ' reyes ', first_name: 'LUISA', birth_date: '1961-10-30' })?.uuid).toBe('b');
  expect(findLocalDuplicate(residents, { last_name: 'Reyes', first_name: 'Luisa', birth_date: '1961-10-31' })).toBeUndefined();
  expect(findLocalDuplicate(residents, { last_name: 'Reyes', first_name: 'Old', birth_date: '1990-01-01' })).toBeUndefined(); // inactive
});

test('offline resident search: every word matches in any order, inactive rows stay out', () => {
  const ids = (o) => searchResidents(residents, households, { asOf: AS_OF, ...o }).items.map((r) => r.uuid);
  expect(ids({ q: 'luisa' })).toEqual(['b']);
  expect(ids({ q: 'Reyes, Luisa' })).toEqual(['b']);
  expect(ids({ q: 'luisa reyes' })).toEqual(['b']);
  expect(ids({ q: 'gone' })).toEqual([]);
  expect(ids({ q: 'old' })).toEqual([]);
  expect(ids({ ageGroup: 'SC' })).toEqual(['a', 'b']);
  expect(ids({ zoneId: '2', groupBy: 'name' })).toEqual(['d', 'g']);
});

test('offline resident search: pages count households when grouped, and member counts cover the whole family', () => {
  const first = searchResidents(residents, households, { asOf: AS_OF, page: 1, pageSize: 1 });
  expect(first).toMatchObject({ total: 2, total_households: 2, total_residents: 5 });
  expect(first.items.map((r) => r.uuid)).toEqual(['a', 'b', 'c']);
  expect(searchResidents(residents, households, { asOf: AS_OF, page: 2, pageSize: 1 }).items.map((r) => r.uuid)).toEqual(['d', 'g']);
  expect(searchResidents(residents, households, { asOf: AS_OF, q: 'luisa' }).items[0].household_member_count).toBe(3);
  expect(searchResidents(residents, households, { asOf: AS_OF, groupBy: 'name', pageSize: 2 })).toMatchObject({ total: 5, items: [{ uuid: 'a' }, { uuid: 'd' }] });
});
