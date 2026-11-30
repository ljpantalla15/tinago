// Builders for local changes that also queue their sync ops (BUILD_PLAN.md 7.3, 7.4).
// Each returns { households, residents, ops } for LocalStore.commitChange(), so the change and its op save together.

export const uuid = () => crypto.randomUUID();
/** Label shown until the server assigns the real household number. */
export const pendingLabel = (id) => `PENDING-${id.slice(0, 8)}`;
export const isPending = (householdNo) => typeof householdNo === 'string' && householdNo.startsWith('PENDING-');

const HOUSEHOLD_FIELDS = ['zone_id', 'date_of_visit', 'address_line', 'water_source_code', 'toilet_facility_code', 'is_4ps_household', 'fourps_household_id', 'reviewed_by_name', 'notice_given_on'];

/**
 * A new household with its members, encoded offline. Members are { ...resident fields, medical_conditions }.
 * Ops are ordered: the household first, then each member.
 */
export function newHouseholdChange(household, members = [], { newId = uuid } = {}) {
  const hid = newId();
  const today = new Date().toISOString();
  const hRow = { ...household, uuid: hid, household_no: pendingLabel(hid), row_version: 1, is_active: true, updated_at: today, sync_state: 'saved' };
  const ops = [{ op_id: newId(), entity: 'household', uuid: hid, action: 'create', payload: Object.fromEntries(HOUSEHOLD_FIELDS.filter((k) => household[k] !== undefined).map((k) => [k, household[k]])) }];
  const residents = members.map((m) => {
    const rid = newId();
    ops.push({ op_id: newId(), entity: 'resident', uuid: rid, action: 'create', payload: { ...m, household_uuid: hid } });
    return { ...m, uuid: rid, household_uuid: hid, row_version: 1, is_active: true, updated_at: today, sync_state: 'saved' };
  });
  return { households: [hRow], residents, ops };
}

/** Edit fields of a resident already on the phone. base_version is the version the edit started from. */
export function updateResidentChange(resident, patch, { newId = uuid } = {}) {
  return {
    residents: [{ ...resident, ...patch, sync_state: 'saved' }],
    ops: [{ op_id: newId(), entity: 'resident', uuid: resident.uuid, action: 'update', base_version: resident.row_version, payload: patch }],
  };
}

export function deactivateResidentChange(resident, reason, { newId = uuid } = {}) {
  return {
    residents: [{ ...resident, is_active: false, deactivation_reason: reason, sync_state: 'saved' }],
    ops: [{ op_id: newId(), entity: 'resident', uuid: resident.uuid, action: 'deactivate', base_version: resident.row_version, payload: { reason } }],
  };
}

export function restoreResidentChange(resident, { newId = uuid } = {}) {
  return {
    residents: [{ ...resident, is_active: true, deactivation_reason: null, sync_state: 'saved' }],
    ops: [{ op_id: newId(), entity: 'resident', uuid: resident.uuid, action: 'restore', base_version: resident.row_version, payload: {} }],
  };
}

/**
 * One visit saved as one group (BUILD_PLAN.md 8.4 step 8, 8.6). `changes` lists what the BHW did to members:
 *   { type: 'update', resident, patch } | { type: 'left', resident, reason } | { type: 'add', member }
 * The visit op comes last. Every op carries the same group_id, so the server applies all of them or none.
 * The snapshot is the household and its active members as confirmed on this visit.
 */
export function visitChange({ household, members = [], round, date_of_visit, outcome = 'VISITED', attempts = 1, notice_given = false, notes = null, changes = [], existingVisit = null }, { newId = uuid } = {}) {
  const group_id = newId();
  const out = { households: [], residents: [], visits: [], ops: [] };
  let hh = household;
  const final = new Map(members.map((m) => [m.uuid, m]));
  for (const c of changes) {
    if (c.type === 'household') {
      hh = { ...hh, ...c.patch };
      out.households = [{ ...hh, sync_state: 'saved' }];
      out.ops.push({ op_id: newId(), entity: 'household', uuid: household.uuid, action: 'update', base_version: household.row_version, payload: c.patch });
    } else if (c.type === 'update') {
      const part = updateResidentChange(final.get(c.resident.uuid) ?? c.resident, c.patch, { newId });
      out.residents.push(...part.residents);
      out.ops.push(...part.ops);
      final.set(c.resident.uuid, part.residents[0]);
    } else if (c.type === 'left') {
      const part = deactivateResidentChange(final.get(c.resident.uuid) ?? c.resident, c.reason, { newId });
      out.residents.push(...part.residents);
      out.ops.push(...part.ops);
      final.set(c.resident.uuid, part.residents[0]);
    } else if (c.type === 'add') {
      const rid = newId();
      const row = { ...c.member, uuid: rid, household_uuid: household.uuid, row_version: 1, is_active: true, updated_at: new Date().toISOString(), sync_state: 'saved' };
      out.residents.push(row);
      out.ops.push({ op_id: newId(), entity: 'resident', uuid: rid, action: 'create', payload: { ...c.member, household_uuid: household.uuid } });
      final.set(rid, row);
    }
  }
  const active = [...final.values()].filter((m) => m.is_active !== false);
  const vid = existingVisit?.uuid ?? newId();
  const snapshot = outcome === 'VISITED' ? { household: hh, members: active } : null;
  const fields = { date_of_visit, outcome, attempts, notice_given, notes, snapshot };
  out.visits.push({ ...existingVisit, uuid: vid, round_uuid: round.uuid, household_uuid: household.uuid, ...fields, updated_at: new Date().toISOString(), sync_state: 'saved' });
  // A visit already on the phone (Not home earlier) is updated. A new one is created.
  out.ops.push(existingVisit
    ? { op_id: newId(), entity: 'visit', uuid: vid, action: 'update', payload: fields }
    : { op_id: newId(), entity: 'visit', uuid: vid, action: 'create', payload: { household_uuid: household.uuid, round_uuid: round.uuid, ...fields } });
  out.ops.forEach((o) => { o.group_id = group_id; });
  return out;
}

/** Change an earlier visit, for example Not home to Visited on the second try. */
export function updateVisitChange(visit, patch, { newId = uuid } = {}) {
  return {
    visits: [{ ...visit, ...patch, sync_state: 'saved' }],
    ops: [{ op_id: newId(), entity: 'visit', uuid: visit.uuid, action: 'update', payload: patch }],
  };
}
