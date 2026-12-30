// Read-side helpers for screens that work from the phone's local database (BUILD_PLAN.md T21).
// Pure functions over decrypted rows, so Vitest can test them without a browser.
import { ageYears, ageMonths, ageRiskGroup, inMasterlist, MASTERLIST_KEYS, DISABILITY_TYPES } from '@bhc/shared';
import { ZONES } from '../constants.js';

export const zoneName = (id) => ZONES.find((z) => z.id === Number(id))?.name ?? `Zone ${id}`;

/** A resident as the screens expect it: with age fields, household number, and zone name. */
export function residentView(r, household, asOf) {
  const view = { ...r, id: r.uuid, household_id: r.household_uuid };
  if (r.birth_date) {
    view.age_years = ageYears(r.birth_date, asOf);
    view.age_months = ageMonths(r.birth_date, asOf);
    view.age_risk_group = ageRiskGroup(r.birth_date, asOf);
  }
  if (household) {
    view.household_no = household.household_no;
    view.zone_id = household.zone_id;
    view.zone_name = zoneName(household.zone_id);
  }
  if (r.disability_type_code && !r.disability_type) {
    view.disability_type = DISABILITY_TYPES.find((d) => d.code === r.disability_type_code)?.label ?? null;
  }
  return view;
}

const fullName = (r) => `${r.last_name}, ${r.first_name}`;

/** One summary per active household: head, member count, last visit, sync state. Newest visit first. */
export function householdSummaries(households, residents) {
  const byHousehold = new Map();
  for (const r of residents) {
    if (r.is_active === false) continue;
    if (!byHousehold.has(r.household_uuid)) byHousehold.set(r.household_uuid, []);
    byHousehold.get(r.household_uuid).push(r);
  }
  return households
    .filter((h) => h.is_active !== false)
    .map((h) => {
      const members = byHousehold.get(h.uuid) || [];
      const head = members.find((m) => m.relation_to_head === 'HEAD');
      return {
        id: h.uuid, uuid: h.uuid, household_no: h.household_no, zone_id: h.zone_id, zone_name: zoneName(h.zone_id),
        date_of_visit: h.date_of_visit, address_line: h.address_line ?? null, member_count: members.length,
        head_name: head ? fullName(head) : null, member_names: members.map((m) => `${fullName(m)} ${m.middle_name ?? ''}`),
        sync_state: h.sync_state ?? 'synced',
      };
    })
    .sort((a, b) => String(b.date_of_visit).localeCompare(String(a.date_of_visit)) || b.household_no.localeCompare(a.household_no));
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Search on household number or any member's name, plus an optional zone. */
export function filterSummaries(summaries, { q = '', zoneId = '' } = {}) {
  const needle = norm(q);
  return summaries.filter((s) => (!zoneId || String(s.zone_id) === String(zoneId))
    && (!needle || norm(s.household_no).includes(needle) || s.member_names.some((n) => norm(n).includes(needle))));
}

/** Active residents on one masterlist, shaped like the API rows, optionally within one zone. */
export const ALL_RESIDENTS = 'ALL_RESIDENTS';

export function masterlistRows(category, residents, households, { zoneId = '', asOf } = {}) {
  const hh = new Map(households.filter((h) => h.is_active !== false).map((h) => [h.uuid, h]));
  return residents
    .filter((r) => r.is_active !== false && hh.has(r.household_uuid))
    .map((r) => residentView(r, hh.get(r.household_uuid), asOf))
    .filter((r) => (!zoneId || String(r.zone_id) === String(zoneId)) && (category === ALL_RESIDENTS || inMasterlist(category, r, asOf)));
}

const RELATION_ORDER = { HEAD: 1, SPOUSE: 2, SON: 3, DAUGHTER: 4 };
const byKeys = (...keys) => (a, b) => {
  for (const k of keys) { const c = String(k(a)).localeCompare(String(k(b))); if (c) return c; }
  return 0;
};

/**
 * Active residents from the phone's copy, shaped like GET /api/residents, for when there is no connection.
 * Every word of `q` must be in the name. Pages count households when grouped, residents otherwise.
 */
export function searchResidents(residents, households, { q = '', zoneId = '', ageGroup = '', groupBy = 'household', page = 1, pageSize = 15, asOf } = {}) {
  const all = masterlistRows(ALL_RESIDENTS, residents, households, { asOf });
  const memberCount = {};
  for (const r of all) memberCount[r.household_id] = (memberCount[r.household_id] ?? 0) + 1;
  const words = norm(String(q).replace(/,/g, ' ')).split(' ').filter(Boolean);
  const found = all
    .filter((r) => (!zoneId || String(r.zone_id) === String(zoneId)) && (!ageGroup || r.age_risk_group === ageGroup))
    .filter((r) => { const name = norm(`${r.last_name} ${r.first_name} ${r.middle_name ?? ''}`); return words.every((w) => name.includes(w)); })
    .map((r) => ({ ...r, household_member_count: memberCount[r.household_id] }));
  const grouped = groupBy === 'household';
  found.sort(grouped
    ? byKeys((r) => r.household_no, (r) => r.household_id, (r) => RELATION_ORDER[r.relation_to_head] ?? 5, (r) => r.birth_date)
    : byKeys((r) => r.last_name, (r) => r.first_name, (r) => r.id));
  const ids = [...new Set(found.map((r) => r.household_id))];
  const start = (page - 1) * pageSize;
  const pageIds = new Set(ids.slice(start, start + pageSize));
  return {
    items: grouped ? found.filter((r) => pageIds.has(r.household_id)) : found.slice(start, start + pageSize),
    total: grouped ? ids.length : found.length, total_residents: found.length, total_households: ids.length,
  };
}

/** Resident counts for every programme list and for all residents. */
export function masterlistCounts(residents, households, opts = {}) {
  return Object.fromEntries([...MASTERLIST_KEYS, ALL_RESIDENTS].map((k) => [k, masterlistRows(k, residents, households, opts).length]));
}

/** An active resident already on the phone with the same name and birth date (exact match, ignoring case). */
export function findLocalDuplicate(residents, candidate) {
  const key = (r) => `${norm(r.last_name)}|${norm(r.first_name)}|${r.birth_date}`;
  const want = key(candidate);
  return residents.find((r) => r.is_active !== false && key(r) === want);
}
