// Read-side helpers for screens that work from the phone's local database (BUILD_PLAN.md T21).
// Pure functions over decrypted rows, so Vitest can test them without a browser.
import { ageYears, ageMonths, ageRiskGroup, inMasterlist, MASTERLIST_KEYS, DISABILITY_TYPES } from '@bhc/shared';
import { ZONES } from '../constants.js';

const zoneName = (id) => ZONES.find((z) => z.id === Number(id))?.name ?? `Purok ${id}`;

/** A resident as the screens expect it: with age fields, household number, and purok name. */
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

/** Search on household number or any member's name, plus an optional purok. */
export function filterSummaries(summaries, { q = '', zoneId = '' } = {}) {
  const needle = norm(q);
  return summaries.filter((s) => (!zoneId || String(s.zone_id) === String(zoneId))
    && (!needle || norm(s.household_no).includes(needle) || s.member_names.some((n) => norm(n).includes(needle))));
}

/** Active residents on one masterlist, shaped like the API rows, optionally within one purok. */
export const ALL_RESIDENTS = 'ALL_RESIDENTS';

export function masterlistRows(category, residents, households, { zoneId = '', asOf } = {}) {
  const hh = new Map(households.filter((h) => h.is_active !== false).map((h) => [h.uuid, h]));
  return residents
    .filter((r) => r.is_active !== false && hh.has(r.household_uuid))
    .map((r) => residentView(r, hh.get(r.household_uuid), asOf))
    .filter((r) => (!zoneId || String(r.zone_id) === String(zoneId)) && (category === ALL_RESIDENTS || inMasterlist(category, r, asOf)));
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
