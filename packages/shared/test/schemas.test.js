import test from 'node:test';
import assert from 'node:assert/strict';
import { residentCreateSchema, householdCreateSchema, masterlistQuerySchema, residentUpdateSchema } from '../src/index.js';

const base = { last_name: 'Reyes', first_name: 'Ana', relation_to_head: 'HEAD', birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG' };
const fail = (schema, data, path) => {
  const r = schema.safeParse(data);
  assert.equal(r.success, false);
  if (path) assert.ok(r.error.issues.some((i) => i.path.join('.').includes(path)), JSON.stringify(r.error.issues));
};

test('resident rules mirror the database checks', () => {
  assert.equal(residentCreateSchema.safeParse(base).success, true);
  fail(residentCreateSchema, { ...base, sex: 'M', is_pregnant: true, lmp_date: '2026-01-01' }, 'is_pregnant');
  fail(residentCreateSchema, { ...base, is_pregnant: true }, 'lmp_date');
  fail(residentCreateSchema, { ...base, sex: 'M', uses_fp: true, fp_method_code: 'CON' }, 'uses_fp');
  fail(residentCreateSchema, { ...base, uses_fp: true }, 'fp_method_code');
  fail(residentCreateSchema, { ...base, fp_method_code: 'OTH' }, 'fp_method_other');
  fail(residentCreateSchema, { ...base, relation_to_head: 'OTHER' }, 'relation_other');
  fail(residentCreateSchema, { ...base, religion_code: 'OTH' }, 'religion_other');
  fail(residentCreateSchema, { ...base, philhealth_id: '123' }, 'philhealth_id');
  fail(residentCreateSchema, { ...base, philhealth_category: 'DIRECT', philhealth_membership: 'DEPENDENT' }, 'philhealth_category');
  fail(residentCreateSchema, { ...base, disability_type_code: 'LD' }, 'disability_type_code');
  fail(residentCreateSchema, { ...base, birth_date: '1899-12-31' }, 'birth_date');
  fail(residentCreateSchema, { ...base, education_code: 'XX' }, 'education_code');
});

test('household needs exactly one head and a valid number', () => {
  const hh = { household_no: '202611-BHCT-00012', date_of_visit: '2026-01-01', zone_id: 1, members: [base] };
  assert.equal(householdCreateSchema.safeParse(hh).success, true);
  fail(householdCreateSchema, { ...hh, members: [base, base] }, 'members');
  fail(householdCreateSchema, { ...hh, household_no: 'bad' }, 'household_no');
  fail(householdCreateSchema, { ...hh, fourps_household_id: 'X1' }, 'fourps_household_id');
});

test('update and masterlist query schemas', () => {
  fail(residentUpdateSchema, {});
  assert.equal(masterlistQuerySchema.safeParse({ category: 'PWD' }).success, true);
  fail(masterlistQuerySchema, { category: 'NOPE' });
});
