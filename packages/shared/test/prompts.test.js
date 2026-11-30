import test from 'node:test';
import assert from 'node:assert/strict';
import { revisitPrompts, PROMPT_CODES } from '../src/index.js';

const base = { birth_date: '1990-01-01', sex: 'F', is_pregnant: false, philhealth_id: '012345678901' };
const codes = (m, ctx) => revisitPrompts(m, ctx).map((p) => p.code);
const ctx = { lastVisit: '2026-06-01', visitDate: '2026-11-30' };

test('a member with nothing to ask gets no prompt', () => {
  assert.deepEqual(codes(base, ctx), []);
  assert.deepEqual(revisitPrompts({}, ctx), []);
});

test('pregnancy with LMP over 42 weeks ago asks for the outcome; at 42 weeks it does not', () => {
  // 2026-11-30 minus 294 days (42 weeks) = 2026-02-09; 295 days is 42 weeks and 1 day
  assert.deepEqual(codes({ ...base, is_pregnant: true, lmp_date: '2026-02-09' }, ctx), []);
  const p = revisitPrompts({ ...base, is_pregnant: true, lmp_date: '2026-02-08' }, ctx);
  assert.deepEqual(p.map((x) => x.code), ['PREGNANCY_OUTCOME']);
  assert.equal(p[0].kind, 'ask');
  assert.deepEqual(p[0].options.map((o) => o.code), ['DELIVERED', 'OTHER']);
  assert.deepEqual(codes({ ...base, is_pregnant: false, lmp_date: null }, ctx), []);
});

test('age group change is reported with the old and new group', () => {
  const p = revisitPrompts({ ...base, birth_date: '2021-09-01' }, { lastVisit: '2026-06-01', visitDate: '2026-11-30' }); // 4y 9m, then 5y 2m
  const g = p.find((x) => x.code === 'AGE_GROUP_CHANGED');
  assert.equal(g.from, 'PSAC');
  assert.equal(g.to, 'SAC');
  assert.equal(g.kind, 'info');
  assert.equal(codes({ ...base, birth_date: '2021-09-01' }, { lastVisit: null, visitDate: '2026-11-30' }).includes('AGE_GROUP_CHANGED'), false);
});

test('a woman who turned 15 gets the family planning fields, and at 50 they go away', () => {
  assert.ok(codes({ ...base, birth_date: '2011-08-01' }, ctx).includes('WRA_STARTED'));
  assert.ok(!codes({ ...base, birth_date: '2011-08-01', sex: 'M' }, ctx).includes('WRA_STARTED'));
  assert.ok(codes({ ...base, birth_date: '1976-08-01' }, ctx).includes('WRA_ENDED'));
  assert.ok(!codes({ ...base, birth_date: '1990-08-01' }, ctx).includes('WRA_ENDED'));
});

test('FP status NA suggests CU with the patch to apply', () => {
  const p = revisitPrompts({ ...base, fp_status_code: 'NA' }, ctx).find((x) => x.code === 'FP_SUGGEST_CU');
  assert.equal(p.kind, 'suggest');
  assert.deepEqual(p.patch, { fp_status_code: 'CU' });
  assert.ok(!codes({ ...base, fp_status_code: 'CU' }, ctx).includes('FP_SUGGEST_CU'));
});

test('a blank PhilHealth ID is a reminder', () => {
  for (const blank of [null, undefined, '']) assert.ok(codes({ ...base, philhealth_id: blank }, ctx).includes('PHILHEALTH_BLANK'));
  assert.equal(revisitPrompts({ ...base, philhealth_id: null }, ctx)[0].kind, 'reminder');
});

test('a member who turned 60 since the last visit gets the senior citizen notice', () => {
  assert.ok(codes({ ...base, birth_date: '1966-09-01' }, ctx).includes('TURNED_60'));
  assert.ok(!codes({ ...base, birth_date: '1960-01-01' }, ctx).includes('TURNED_60')); // already 60 at the last visit
  assert.ok(!codes({ ...base, birth_date: '1980-01-01' }, ctx).includes('TURNED_60'));
});

test('every prompt code the rules produce is listed', () => {
  const all = new Set([
    ...codes({ ...base, is_pregnant: true, lmp_date: '2026-01-01', fp_status_code: 'NA', philhealth_id: null, birth_date: '1966-09-01' }, ctx),
    ...codes({ ...base, birth_date: '2011-08-01' }, ctx), ...codes({ ...base, birth_date: '1976-08-01' }, ctx), ...codes({ ...base, birth_date: '2021-09-01' }, ctx),
  ]);
  for (const c of all) assert.ok(PROMPT_CODES.includes(c), c);
  assert.equal(all.size, PROMPT_CODES.length);
});
