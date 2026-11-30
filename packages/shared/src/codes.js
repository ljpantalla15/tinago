// Code lists shared by the API, the web app, the offline cache, and the printed form.
//   code        value stored in the database
//   label       text on app screens
//   paper_label text in the paper legend (used to build the printed legends)
//   print_code  text printed in the table cell on the paper form
// Lists are in paper legend order.

const entry = (code, label, paper_label, print_code = code, extra = {}) => ({
  code, label, paper_label, print_code, ...extra,
});

export const RELATIONS_TO_HEAD = [
  entry('HEAD', 'Head', 'Head', '1'),
  entry('SPOUSE', 'Spouse', 'Spouse', '2'),
  entry('SON', 'Son', 'Son', '3'),
  entry('DAUGHTER', 'Daughter', 'Daughter', '4'),
  entry('OTHER', 'Others (specify)', 'Others, specify relation', '5'),
];

export const SEXES = [
  entry('M', 'Male', 'Male'),
  entry('F', 'Female', 'Female'),
];

export const CIVIL_STATUSES = [
  entry('M', 'Married', 'Married'),
  entry('S', 'Single', 'Single'),
  entry('W', 'Widow/er', 'Widow/er'),
  entry('SP', 'Separated', 'Separated'),
  entry('C', 'Cohabitation', 'Cohabitation'),
];

export const EDUCATION_LEVELS = [
  entry('N', 'None', 'None'),
  entry('PS', 'Pre-school', 'Pre-school'),
  entry('ES', 'Elementary student', 'Elem Student'),
  entry('EU', 'Elementary undergraduate', 'Elem Undergrad'),
  entry('EG', 'Elementary graduate', 'Elem Graduate'),
  entry('HS', 'High school student', 'HS Student'),
  entry('HU', 'High school undergraduate', 'HS Undergrad'),
  entry('HG', 'High school graduate', 'HS Graduate'),
  entry('SH', 'Senior high school', 'Senior H/S'),
  entry('ALS', 'Alternative Learning System', 'Adv Learning System'),
  entry('V', 'Vocational course', 'Vocational Course'),
  entry('CS', 'College student', 'College Student'),
  entry('CU', 'College undergraduate', 'College Undergrad'),
  entry('CG', 'College graduate', 'College Graduate'),
  entry('PG', 'Postgraduate / Doctorate', 'Postgrad/Masteral/Doctorate'),
];

// The paper prints religion names, not codes.
const religion = (code, label, paper) => entry(code, label, paper, paper);
export const RELIGIONS = [
  religion('RC', 'Roman Catholic', 'Roman Catholic'),
  religion('CHR', 'Christian', 'Christian'),
  religion('INC', 'Iglesia ni Cristo', 'INC'),
  religion('ISL', 'Islam', 'Islam'),
  religion('BAP', 'Baptist', 'Baptist'),
  religion('BAC', 'Born Again Christian', 'Born Again Christian'),
  religion('BUD', 'Buddhism', 'Buddhism'),
  religion('COG', 'Church of God', 'Church of God'),
  religion('JW', "Jehovah's Witness", 'Jehovahs Witness'),
  religion('PRO', 'Protestant', 'Protestant'),
  religion('SDA', 'Seventh Day Adventist', 'Seventh Day Adventist'),
  religion('LDS', 'LDS-Mormons', 'LDS-Mormons'),
  religion('EVA', 'Evangelical', 'Evangelical'),
  religion('PEN', 'Pentecostal', 'Pentecostal'),
  religion('UNK', 'Unknown', 'Unknown'),
  religion('OTH', 'Others (specify)', 'Others (pls. Specify)'),
];

export const ETHNIC_GROUPS = [
  entry('IP', 'Indigenous Peoples', 'IPs', 'IP'),
  entry('NON_IP', 'Non-IP', 'Non-IPs', 'Non-IP'),
];

export const PHILHEALTH_MEMBERSHIPS = [
  entry('MEMBER', 'Member', 'M - Member', 'M'),
  entry('DEPENDENT', 'Dependent', 'D - Dependent', 'D'),
];

export const PHILHEALTH_CATEGORIES = [
  entry('DIRECT', 'Direct contributor', 'DC - Direct Contributors', 'DC'),
  entry('INDIRECT', 'Indirect contributor', 'IC - Indirect Contributors', 'IC'),
];

export const MEDICAL_CONDITIONS = [
  entry('HPN', 'Hypertension (HPN)', 'HPN - Hypertension'),
  entry('DM', 'Diabetes Mellitus (DM)', 'DM - Diabetes'),
  entry('TB', 'Tuberculosis (TB)', 'TB - Tuberculosis'),
  entry('OTH', 'Others (specify)', 'O - Others (pls. specify)', 'O'),
];

export const DISABILITY_TYPES = [
  entry('LD', 'Learning disability', 'Learning disability'),
  entry('SPEECH', 'Speech impairment', 'Speech impairment'),
  entry('PHYS', 'Physical disability', 'Physical disability'),
  entry('ORTHO', 'Orthopedic', 'Orthopedic'),
  entry('VISUAL', 'Visual disability', 'Visual disability'),
  entry('DHH', 'Deaf and hard-of-hearing', 'Deaf and hard-of-hearing'),
  entry('INTEL', 'Intellectual disability', 'Intellectual disability'),
  entry('PSYCHO', 'Psychosocial disability', 'Psychosocial disability'),
  entry('MENTAL', 'Mental disability', 'Mental disability'),
  entry('CANCER', 'Cancer', 'Cancer'),
  entry('RARE', 'Rare disease', 'Rare disease'),
];

export const FP_METHODS = [
  entry('COC', 'COC (combined oral contraceptive)', 'COC'),
  entry('POP', 'POP (progestin-only pill)', 'POP'),
  entry('INJ', 'Injectable', 'Injectables'),
  entry('IUD', 'IUD', 'IUD'),
  entry('CON', 'Condom', 'Condom'),
  entry('LAM', 'LAM (Lactational Amenorrhea Method)', 'LAM'),
  entry('BTL', 'BTL (Bilateral Tubal Ligation)', 'BTL'),
  entry('IMP', 'Implant', 'Implant'),
  entry('SDM', 'SDM (Standard Days Method)', 'SDM'),
  entry('DPT', 'DPT', 'DPT'),
  entry('WD', 'Withdrawal', 'Withdrawal'),
  entry('OTH', 'Others (specify)', 'Others (pls. specify)', 'O'),
];

export const FP_STATUSES = [
  entry('NA', 'New acceptor', 'NA - New Acceptor'),
  entry('CU', 'Current user', 'CU - Current User'),
  entry('CM', 'Changing method', 'CM - Changing Method'),
  entry('CC', 'Changing clinic', 'CC - Changing Clinic'),
  entry('DO', 'Dropout', 'DO - Dropout'),
  entry('R', 'Restarter', 'R - Restarter'),
];

export const WATER_SOURCES = [
  entry('LV1', 'Level I - Point source (protected well/spring)', 'Lv I - Point Source', 'Lv I'),
  entry('LV2', 'Level II - Communal faucet system or stand posts', 'Lv II - Communal faucet system or stand posts', 'Lv II'),
  entry('LV3', 'Level III - Waterworks system / piped house connection', 'Lv III - Waterworks system or individual house connection', 'Lv III'),
  entry('O', 'Doubtful sources (open dug well, surface water, etc.)', 'O - For doubtful sources, open dug well etc.', 'O'),
];

export const TOILET_FACILITIES = [
  entry('P', 'Pour/flush toilet connected to septic tank (Sanitary)', 'P - Pour/flush toilet connected to septic tank', 'P', { sanitary: true }),
  entry('PF', 'Pour/flush connected to septic tank & sewerage (Sanitary)', 'PF - Pour/flush toilet connected to septic tank and to sewerage system', 'PF', { sanitary: true }),
  entry('VIP', 'Ventilated improved pit latrine or composting toilet (Sanitary)', 'VIP - Ventilated improved pit latrine (VIP) or composting toilet', 'VIP', { sanitary: true }),
  entry('WS', 'Water-sealed toilet connected to open drain (Unsanitary)', 'WS - Water-sealed connected to open drain', 'WS', { sanitary: false }),
  entry('OH', 'Overhung latrine (Unsanitary)', 'OH - Overhung Latrine', 'OH', { sanitary: false }),
  entry('OP', 'Open-pit latrine (Unsanitary)', 'OP - Open-pit Latrine', 'OP', { sanitary: false }),
  entry('WO', 'Without toilet facility (Unsanitary)', 'WO - Without toilet', 'WO', { sanitary: false }),
];

export const AGE_RISK_GROUP_LIST = [
  entry('N', 'Newborn (0-28 days)', 'N - Newborn (0-28 days)'),
  entry('I', 'Infant (29 days - 11 mos)', 'I - Infant (29 days-1 y/o)'),
  entry('PSAC', 'Preschool child (1-4 yrs)', 'PSAC - 1-4 y/o'),
  entry('SAC', 'School-age child (5-9 yrs)', 'SAC - School Age (5-9 y/o)'),
  entry('AD', 'Adolescent (10-19 yrs)', 'Ad - Adolescent (10-19 y/o)', 'Ad'),
  entry('A', 'Adult (20-59 yrs)', 'A - Adult (20-59 y/o)'),
  entry('SC', 'Senior Citizen (60+ yrs)', 'SC - Senior Citizen'),
];

export const AGE_RISK_GROUPS = Object.fromEntries(AGE_RISK_GROUP_LIST.map((g) => [g.code, g.label]));

export const MASTERLIST_CATEGORIES = [
  { key: 'SENIOR_CITIZEN', label: 'Senior Citizens (60+)', desc: 'Residents aged 60 and older' },
  { key: 'UNDER_FIVE', label: 'Under-Five Children (0-4)', desc: 'Infants and young children' },
  { key: 'PREGNANT', label: 'Pregnant Women', desc: 'Active pregnant mothers' },
  { key: 'PWD', label: 'Persons with Disabilities (PWD)', desc: 'Residents registered with disability' },
];

// Visit rounds (BUILD_PLAN.md 8.2, 8.3).
export const VISIT_OUTCOMES = [
  entry('VISITED', 'Visited', 'Visited', 'V'),
  entry('NOT_HOME', 'Not home', 'Not home', 'NH'),
  entry('REFUSED', 'Refused', 'Refused', 'R'),
  entry('MOVED_AWAY', 'Moved away', 'Moved away', 'MA'),
  entry('HOUSE_VACANT', 'House vacant', 'House vacant', 'HV'),
];

/** Reasons a member leaves a household at a revisit. Moving to another household and duplicates need a link and come later. */
export const LEAVE_REASONS = [
  entry('DECEASED', 'Died', 'Died'),
  entry('MOVED_OUT_BRGY', 'Left the barangay', 'Left the barangay'),
  entry('DATA_REQUEST', 'Asked to be removed', 'Asked to be removed'),
];

/** Every list by name, for GET /api/lookups and the offline cache. */
export const LOOKUPS = {
  relations_to_head: RELATIONS_TO_HEAD,
  sexes: SEXES,
  civil_statuses: CIVIL_STATUSES,
  education_levels: EDUCATION_LEVELS,
  religions: RELIGIONS,
  ethnic_groups: ETHNIC_GROUPS,
  philhealth_memberships: PHILHEALTH_MEMBERSHIPS,
  philhealth_categories: PHILHEALTH_CATEGORIES,
  medical_conditions: MEDICAL_CONDITIONS,
  disability_types: DISABILITY_TYPES,
  fp_methods: FP_METHODS,
  fp_statuses: FP_STATUSES,
  water_sources: WATER_SOURCES,
  toilet_facilities: TOILET_FACILITIES,
  age_risk_groups: AGE_RISK_GROUP_LIST,
};

export const codesOf = (list) => list.map((e) => e.code);

/** Text printed in the form cell for a code. Empty string when the code is empty. */
export function printCode(list, code) {
  if (code == null || code === '') return '';
  const found = list.find((e) => e.code === code);
  return found ? found.print_code : '';
}
