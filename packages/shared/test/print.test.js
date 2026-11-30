import test from 'node:test';
import assert from 'node:assert/strict';
import { printRow, sortMembersForPrint, printMedicalHistory } from '../src/index.js';

const household = { date_of_visit: '2026-11-30', household_no: '202611-BHCT-00012', is_4ps_household: false, water_source_code: 'LV3', toilet_facility_code: 'P' };

test('print row has 27 columns and maps a pregnant woman using an implant', () => {
  const member = {
    last_name: 'Reyes', first_name: 'Ana', middle_name: 'Cruz', relation_to_head: 'SPOUSE',
    birth_date: '1996-04-12', sex: 'F', civil_status_code: 'M', education_code: 'HG',
    religion_code: 'RC', ethnic_group: 'NON_IP', philhealth_membership: 'MEMBER', philhealth_category: 'DIRECT',
    medical_conditions: [{ condition_code: 'HPN' }], is_pregnant: true, lmp_date: '2026-09-02',
    uses_fp: true, fp_method_code: 'IMP', fp_status_code: 'CU', occupation: 'Vendor',
  };
  const row = printRow(household, member, '2026-11-30');
  assert.equal(row.length, 27);
  assert.deepEqual(
    [row[6], row[8], row[11], row[12], row[13], row[14], row[16], row[17], row[18], row[19], row[20], row[21], row[22], row[23], row[24], row[25]],
    ['2', '30y 7m', 'HG', 'Roman Catholic', 'Non-IP', 'No', 'M', 'DC', 'HPN', 'A', '2026-09-02', 'Y', 'IMP', 'CU', 'Lv III', 'P'],
  );
});

test('a man leaves columns 21 to 24 blank', () => {
  const row = printRow(household, { last_name: 'Reyes', first_name: 'Jo', relation_to_head: 'HEAD', birth_date: '1986-01-01', sex: 'M', civil_status_code: 'M', education_code: 'CG' }, '2026-11-30');
  assert.deepEqual(row.slice(20, 24), ['', '', '', '']);
});

test('relation 5 shows the relation, and members sort head, spouse, children by age, others', () => {
  const members = [
    { relation_to_head: 'OTHER', relation_other: 'Nephew', birth_date: '2000-01-01' },
    { relation_to_head: 'SON', birth_date: '2010-01-01' },
    { relation_to_head: 'HEAD', birth_date: '1980-01-01' },
    { relation_to_head: 'SON', birth_date: '2005-01-01' },
  ];
  assert.deepEqual(sortMembersForPrint(members).map((m) => m.birth_date), ['1980-01-01', '2005-01-01', '2010-01-01', '2000-01-01']);
  assert.equal(printRow(household, members[0], '2026-11-30')[6], '5 - Nephew');
});

test('medical history prints codes and others text', () => {
  assert.equal(printMedicalHistory([{ condition_code: 'DM' }, { condition_code: 'HPN' }]), 'HPN, DM');
  assert.equal(printMedicalHistory([{ condition_code: 'OTH', other_specify: 'Asthma' }]), 'O - Asthma');
});

test('a member with no birth date yet prints blank age and group instead of throwing', () => {
  const row = printRow(household, { last_name: 'Cruz', first_name: 'Ana', relation_to_head: 'HEAD' }, '2026-11-30');
  assert.equal(row[7], '');
  assert.equal(row[8], '');
  assert.equal(row[19], '');
});
