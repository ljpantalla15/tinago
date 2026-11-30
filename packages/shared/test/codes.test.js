import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOKUPS, SexEnum, EducationCodeEnum, FpMethodCodeEnum, WATER_SOURCES, codesOf, printCode, RELATIONS_TO_HEAD, AGE_RISK_GROUP_LIST } from '../src/index.js';

test('every code entry has code, label, paper_label, print_code and unique codes', () => {
  for (const [name, list] of Object.entries(LOOKUPS)) {
    const codes = codesOf(list);
    assert.equal(new Set(codes).size, codes.length, `${name} has duplicate codes`);
    for (const e of list) {
      for (const k of ['code', 'label', 'paper_label', 'print_code']) {
        assert.equal(typeof e[k], 'string', `${name}.${e.code}.${k}`);
        assert.ok(e[k].length > 0, `${name}.${e.code}.${k} empty`);
      }
    }
  }
});

test('list sizes match the paper legends and schema', () => {
  assert.equal(LOOKUPS.education_levels.length, 15);
  assert.equal(LOOKUPS.religions.length, 16);
  assert.equal(LOOKUPS.fp_methods.length, 12);
  assert.equal(LOOKUPS.toilet_facilities.length, 7);
  assert.deepEqual(EducationCodeEnum.options, codesOf(LOOKUPS.education_levels));
  assert.ok(FpMethodCodeEnum.options.includes('WD'));
  assert.deepEqual(SexEnum.options, ['M', 'F']);
});

test('print codes follow the paper, not the database', () => {
  assert.equal(printCode(WATER_SOURCES, 'LV3'), 'Lv III');
  assert.equal(printCode(AGE_RISK_GROUP_LIST, 'AD'), 'Ad');
  assert.deepEqual(codesOf(RELATIONS_TO_HEAD).map((c) => printCode(RELATIONS_TO_HEAD, c)), ['1', '2', '3', '4', '5']);
  assert.equal(printCode(WATER_SOURCES, null), '');
});

import { VISIT_OUTCOMES, LEAVE_REASONS } from '../src/codes.js';
import { test as t2 } from 'node:test';
import assert2 from 'node:assert/strict';
t2('visit outcomes and leave reasons match the plan (8.2, 8.3)', () => {
  assert2.deepEqual(VISIT_OUTCOMES.map((e) => e.code), ['VISITED', 'NOT_HOME', 'REFUSED', 'MOVED_AWAY', 'HOUSE_VACANT']);
  assert2.deepEqual(LEAVE_REASONS.map((e) => e.code), ['DECEASED', 'MOVED_OUT_BRGY', 'DATA_REQUEST']);
});
