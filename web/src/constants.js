import { ageRiskGroup as sharedAgeRiskGroup, ageDays as sharedAgeDays } from '@bhc/shared';

// Tinago has 7 puroks. Ids 1 to 7 match the zones table (scripts/add-zones.js creates them in this order).
export const ZONES = [
  { id: 1, name: 'Purok 1', description: '' },
  { id: 2, name: 'Purok 2', description: '' },
  { id: 3, name: 'Purok 3', description: '' },
  { id: 4, name: 'Purok 4', description: '' },
  { id: 5, name: 'Purok 5', description: '' },
  { id: 6, name: 'Purok 6', description: '' },
  { id: 7, name: 'Purok 7', description: '' },
];

// Code lists, age group, and masterlist rules live in packages/shared.
export {
  RELATIONS_TO_HEAD, CIVIL_STATUSES, EDUCATION_LEVELS, RELIGIONS, MEDICAL_CONDITIONS,
  DISABILITY_TYPES, FP_METHODS, FP_STATUSES, WATER_SOURCES, TOILET_FACILITIES,
  MASTERLIST_CATEGORIES, AGE_RISK_GROUPS, PHILHEALTH_MEMBERSHIPS, PHILHEALTH_CATEGORIES, ETHNIC_GROUPS,
} from '@bhc/shared';

/* -------------------------------------------------------------------------- *
 * Programme colour is a system, not decoration: each masterlist programme
 * owns exactly one flat field, and every chip that carries that programme's
 * identity uses the same field. Nothing else in the app is allowed to be
 * these colours.
 * -------------------------------------------------------------------------- */
export const PROGRAMME_STYLE = {
  SENIOR_CITIZEN: { wall: 'wall-senior', chip: 'chip-senior', ink: '#7a5200' },
  UNDER_FIVE: { wall: 'wall-child', chip: 'chip-child', ink: '#0b7a3d' },
  PREGNANT: { wall: 'wall-maternal', chip: 'chip-maternal', ink: '#c22560' },
  PWD: { wall: 'wall-pwd', chip: 'chip-pwd', ink: '#5b3fa8' },
};

/** Target-group chips borrow a programme colour only when one owns them. */
export function ageGroupChip(group) {
  if (group === 'SC') return 'chip-senior';
  if (group === 'N' || group === 'I' || group === 'PSAC') return 'chip-child';
  return 'chip-plain';
}

/** Target group from a birth date. `ref` is a Date (local day) or omitted for today. */
export function ageRiskGroup(dob, ref = new Date()) {
  if (!dob) return null;
  const asOf = ref instanceof Date
    ? `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-${String(ref.getDate()).padStart(2, '0')}`
    : ref;
  if (sharedAgeDays(dob, asOf) < 0) return null;
  return sharedAgeRiskGroup(dob, asOf);
}

const AGE_GROUP_LABEL = {
  N: 'Newborn', I: 'Infant', PSAC: 'Preschool', SAC: 'School age',
  AD: 'Adolescent', A: 'Adult', SC: 'Senior citizen',
};

/**
 * A member's programme chip. Pregnancy and disability are programmes in their
 * own right and take precedence; otherwise the age group decides.
 */
export function memberChip(member, ref) {
  if (member.is_pregnant) return { cls: 'chip-maternal', label: 'Maternal' };
  if (member.is_pwd) return { cls: 'chip-pwd', label: 'PWD' };
  const g = ageRiskGroup(member.birth_date, ref);
  if (!g) return { cls: 'chip-plain', label: 'Age not set' };
  return { cls: ageGroupChip(g), label: AGE_GROUP_LABEL[g] };
}

/** Short target-group names, keyed by the API's age_risk_group code. */
export const AGE_GROUP_SHORT = AGE_GROUP_LABEL;

/** CSS variable for a chip class, used for folder-tab stripes. */
export const CHIP_VAR = {
  'chip-senior': 'var(--senior)',
  'chip-child': 'var(--child)',
  'chip-maternal': 'var(--maternal)',
  'chip-pwd': 'var(--pwd)',
  'chip-plain': 'var(--plain)',
};

/** Programme stripe for a resident row from the API (uses its age_risk_group). */
export function residentTab(r) {
  if (r.is_pregnant) return CHIP_VAR['chip-maternal'];
  if (r.is_pwd) return CHIP_VAR['chip-pwd'];
  return CHIP_VAR[ageGroupChip(r.age_risk_group)];
}

/** Masterlist category to its programme theme class. */
export const CATEGORY_THEME = {
  SENIOR_CITIZEN: 't-senior',
  UNDER_FIVE: 't-child',
  PREGNANT: 't-maternal',
  PWD: 't-pwd',
};

/* Field names in plain words, for the change history. Anything not listed is tidied from its column name. */
export const FIELD_LABELS = {
  last_name: 'Last name', first_name: 'First name', middle_name: 'Middle name',
  relation_to_head: 'Relation to head', relation_other: 'Relation (other)',
  birth_date: 'Birth date', sex: 'Sex', civil_status_code: 'Civil status',
  education_code: 'Education', religion_code: 'Religion', religion_other: 'Religion (other)',
  ethnic_group: 'Ethnic group', occupation: 'Occupation',
  philhealth_id: 'PhilHealth ID', philhealth_membership: 'PhilHealth membership', philhealth_category: 'PhilHealth category',
  is_pregnant: 'Pregnancy', lmp_date: 'Last menstrual period', uses_fp: 'Family planning',
  fp_method_code: 'FP method', fp_method_other: 'FP method (other)', fp_status_code: 'FP status',
  is_pwd: 'PWD', disability_type_code: 'Disability type',
  is_active: 'Active status', deactivation_reason: 'Archive reason',
  medical_conditions: 'Medical conditions',
};
export const fieldLabel = (f) => FIELD_LABELS[f] || f.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/* Bookkeeping columns say nothing a person needs; the history hides them unless they are all that changed. */
export const QUIET_FIELDS = new Set(['updated_at', 'updated_by', 'deactivated_at', 'deactivated_by', 'created_at', 'created_by']);
