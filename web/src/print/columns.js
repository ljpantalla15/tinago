// The 27 columns of the paper Household Profiling Form (BUILD_PLAN.md 9.4). Widths are millimetres and add up to the 310.2 mm table.
// nowrap: a date, shrunk to fit instead of wrapped. breakAny: digits, split between digits onto two lines.
// req: the header prints in dark red, as on the paper. group: a header cell that spans the columns listed in `span`.
export const COLUMNS = [
  { n: 1, title: 'Date of Visit', hint: '(yyyy-mm-dd)', w: 11.4, req: true, nowrap: true },
  { n: 2, title: 'Household No.', hint: '(yyyymm-Facility Code-No.(00000))', w: 12.7, req: true },
  { n: 3, title: 'Barangay', w: 10.1, req: true },
  { n: 4, title: 'Last Name', w: 26.0, req: true, group: 'names' },
  { n: 5, title: 'First Name', w: 26.0, req: true, group: 'names' },
  { n: 6, title: 'Middle Name', w: 25.9, req: true, group: 'names' },
  { n: 7, title: 'Relationship of members to HH Head', w: 10.8, req: true },
  { n: 8, title: 'Date of Birth', hint: 'Write the birthday in this date format: yyyy-mm-dd', w: 13.5, req: true, nowrap: true },
  { n: 9, title: 'Age in years and months', w: 9.4, req: true },
  { n: 10, title: 'Sex', w: 7.4, req: true },
  { n: 11, title: 'Civil Status', w: 9.4, req: true },
  { n: 12, title: 'Educational Attainment', w: 9.4 },
  { n: 13, title: 'Religion', w: 7.4 },
  { n: 14, title: 'Ethnicity', hint: 'IPs or Non-IPs', w: 7.4 },
  { n: 15, title: '4Ps member?', hint: 'Yes/NO. If Yes, Pls indicate 4Ps Household ID No.', w: 8.8, req: true },
  { n: 16, title: 'Philhealth ID Number', w: 8.0, wrap: true, breakAny: true },
  { n: 17, title: 'Membership', hint: 'M - Member, D - Dependent', w: 7.4 },
  { n: 18, title: 'Philhealth Category', hint: 'DC - Direct Contributors, IC - Indirect Contributors', w: 7.4 },
  { n: 19, title: 'Medical History', hint: 'HPN - Hypertension, DM - Diabetes, TB - Tuberculosis, O - Others (pls. specify)', w: 9.4, req: true },
  { n: 20, title: 'Classification by Age/Health Risk Group', w: 10.8, req: true },
  { n: 21, title: 'Last Menstrual Period', hint: 'If Pregnant, Write the LMP in this date format: yyyy-mm-dd', w: 12.1, nowrap: true },
  { n: 22, title: 'Using any FP method? Y/N', w: 9.4, group: 'wra' },
  { n: 23, title: 'Family Planning Method used', w: 8.8, group: 'wra' },
  { n: 24, title: 'FP Status (if applicable)', w: 9.4, req: true, group: 'wra' },
  { n: 25, title: 'Type of Water Source', w: 8.8, req: true },
  { n: 26, title: 'Type of Toilet Facility', w: 7.4, req: true },
  { n: 27, title: 'OCCUPATION', w: 15.7, wrap: true },
];

export const GROUPS = {
  names: { title: 'Name of Household Members', req: true, hint: '(Please provide the names of the members of the household starting from the household head followed by spouse, son/daughter (eldest to youngest), and other members)' },
  wra: { title: 'If Women of Reproductive Age (WRA)', req: false },
};

export const ROWS_PER_PAGE = 13;
export const TABLE_WIDTH_MM = 310.2;
export const PAGE = { width: 330.2, height: 215.9, margin: 10 };

/** Text that comes from the paper. These two are not readable on the scan, so they are confirmed in T00 (BUILD_PLAN.md 17). */
export const PAPER_TEXT = {
  instructions: 'Instructions: see the link printed on the paper form',
  confidentiality: 'CONFIDENTIAL: The information in this form is collected under Republic Act No. 11315 (Community-Based Monitoring System Act), Section 10, and is protected by the Data Privacy Act of 2012 (Republic Act No. 10173). It shall be used only for the purposes of the health center and shall not be disclosed to unauthorized persons.',
};
