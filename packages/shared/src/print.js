import {
  RELATIONS_TO_HEAD, CIVIL_STATUSES, EDUCATION_LEVELS, RELIGIONS, ETHNIC_GROUPS,
  PHILHEALTH_MEMBERSHIPS, PHILHEALTH_CATEGORIES, MEDICAL_CONDITIONS, FP_METHODS,
  FP_STATUSES, WATER_SOURCES, TOILET_FACILITIES, AGE_RISK_GROUP_LIST, printCode,
} from './codes.js';
import { ageRiskGroup, formatAge } from './age.js';

const relationNumber = (code) => Number(printCode(RELATIONS_TO_HEAD, code));

/** Head first, then spouse, then children eldest to youngest, then others (plan 9.4). */
export function sortMembersForPrint(members) {
  return [...members].sort(
    (a, b) => relationNumber(a.relation_to_head) - relationNumber(b.relation_to_head)
      || String(a.birth_date).localeCompare(String(b.birth_date)),
  );
}

/** Column 7: number 1 to 5, and for 5 the relation, for example `5 - Nephew`. */
export function printRelation(member) {
  const n = printCode(RELATIONS_TO_HEAD, member.relation_to_head);
  return member.relation_to_head === 'OTHER' && member.relation_other
    ? `${n} - ${member.relation_other}` : n;
}

/** Column 13: religion name, or the specified text for Others. */
export function printReligion(member) {
  if (member.religion_code === 'OTH' && member.religion_other) return member.religion_other;
  return printCode(RELIGIONS, member.religion_code);
}

/** Column 19: `HPN, DM` or `O - Asthma`. */
export function printMedicalHistory(conditions = []) {
  return MEDICAL_CONDITIONS
    .flatMap((c) => conditions.filter((m) => m.condition_code === c.code).map((m) => (
      c.code === 'OTH' ? `O - ${m.other_specify ?? ''}`.trim() : c.print_code
    )))
    .join(', ');
}

/** Column 15: `No` or `Yes - <4Ps ID>`. */
export function print4Ps(household) {
  if (!household.is_4ps_household) return 'No';
  return household.fourps_household_id ? `Yes - ${household.fourps_household_id}` : 'Yes';
}

/**
 * One table row of the paper form, as 27 strings in column order (plan 9.4).
 * Household fields repeat on every member row, as on the paper.
 */
export function printRow(household, member, asOf) {
  const wra = member.sex === 'F' && member.uses_fp != null;
  return [
    household.date_of_visit ?? '',
    household.household_no ?? '',
    household.barangay ?? 'Tinago',
    member.last_name ?? '',
    member.first_name ?? '',
    member.middle_name ?? '',
    printRelation(member),
    member.birth_date ?? '',
    formatAge(member.birth_date, asOf),
    member.sex ?? '',
    printCode(CIVIL_STATUSES, member.civil_status_code),
    printCode(EDUCATION_LEVELS, member.education_code),
    printReligion(member),
    printCode(ETHNIC_GROUPS, member.ethnic_group),
    print4Ps(household),
    member.philhealth_id ?? '',
    printCode(PHILHEALTH_MEMBERSHIPS, member.philhealth_membership),
    printCode(PHILHEALTH_CATEGORIES, member.philhealth_category),
    printMedicalHistory(member.medical_conditions),
    printCode(AGE_RISK_GROUP_LIST, ageRiskGroup(member.birth_date, asOf)),
    member.is_pregnant ? (member.lmp_date ?? '') : '',
    wra ? (member.uses_fp ? 'Y' : 'N') : '',
    wra && member.uses_fp ? (member.fp_method_code === 'OTH' && member.fp_method_other
      ? member.fp_method_other : printCode(FP_METHODS, member.fp_method_code)) : '',
    wra ? printCode(FP_STATUSES, member.fp_status_code) : '',
    printCode(WATER_SOURCES, household.water_source_code),
    printCode(TOILET_FACILITIES, household.toilet_facility_code),
    member.occupation ?? '',
  ];
}
