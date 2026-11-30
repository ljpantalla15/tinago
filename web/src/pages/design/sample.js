// Generated sample data for the design page. No real residents (CLAUDE.md hard rules).
export const HOUSEHOLDS = [
  { no: '202611-BHCT-00012', head: 'Dela Cruz, Maria', purok: 'Purok 1', street: 'Riverside St.', members: 5, visited: '2026-11-03', sync: 'synced' },
  { no: '202611-BHCT-00013', head: 'Santos, Ramon', purok: 'Purok 1', street: 'Riverside St.', members: 4, visited: '2026-11-04', sync: 'saved' },
  { no: 'PENDING-3fa91c2e', head: 'Garcia, Liza', purok: 'Purok 1', street: 'Mabini Ext.', members: 3, visited: '2026-11-30', sync: 'syncing' },
  { no: '202611-BHCT-00015', head: 'Reyes, Antonio', purok: 'Purok 2', street: 'Central Ave.', members: 6, visited: '2026-11-05', sync: 'conflict' },
];

export const MEMBERS = [
  { rel: 1, name: 'Dela Cruz, Maria S.', age: '41y 3m', group: 'A', badges: [] },
  { rel: 2, name: 'Dela Cruz, Pedro R.', age: '43y 9m', group: 'A', badges: [] },
  { rel: 3, name: 'Dela Cruz, Jose P.', age: '3y 4m', group: 'PSAC', badges: [['child', 'Under five']] },
  { rel: 5, name: 'Dela Cruz, Lourdes (mother)', age: '67y 1m', group: 'SC', badges: [['senior', 'Senior']] },
];

export const LISTS = [
  { key: 'SENIOR_CITIZEN', variant: 'senior', label: 'Senior citizens', count: 18 },
  { key: 'UNDER_FIVE', variant: 'child', label: 'Under five', count: 24 },
  { key: 'PREGNANT', variant: 'maternal', label: 'Pregnant', count: 6 },
  { key: 'PWD', variant: 'pwd', label: 'Persons with disability', count: 9 },
];

export const EDUCATION_SAMPLE = [
  ['N', 'None'], ['PS', 'Pre-sch.'], ['ES', 'Elem st.'], ['EU', 'Elem un.'],
  ['EG', 'Elem gr.'], ['HS', 'HS stud.'], ['HU', 'HS und.'], ['HG', 'HS grad.'],
];
