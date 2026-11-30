import { test } from 'vitest';
import assert from 'node:assert/strict';
import { EDUCATION_LEVELS, RELIGIONS, TOILET_FACILITIES } from '@bhc/shared';
import { filterChips, needsFilter, chipSub, gridNeighbor } from '../lib/chips.js';

test('long lists get a filter box, short ones do not', () => {
  assert.equal(needsFilter(EDUCATION_LEVELS), true); // 15
  assert.equal(needsFilter(RELIGIONS), true); // 16
  assert.equal(needsFilter(TOILET_FACILITIES), false); // 7
});

test('typing "hs" narrows education to the high school chips, in legend order', () => {
  const codes = filterChips(EDUCATION_LEVELS, 'hs', '').map((c) => c.code);
  assert.deepEqual(codes, ['HS', 'HU', 'HG']);
});

test('filter matches code, label, and paper label, ignores case and spacing', () => {
  assert.deepEqual(filterChips(EDUCATION_LEVELS, ' COLLEGE ', '').map((c) => c.code), ['CS', 'CU', 'CG']);
  assert.deepEqual(filterChips(EDUCATION_LEVELS, 'als', '').map((c) => c.code), ['ALS']);
  assert.deepEqual(filterChips(RELIGIONS, 'born again', '').map((c) => c.code), ['BAC']);
  assert.deepEqual(filterChips(EDUCATION_LEVELS, 'zzz', ''), []);
  assert.equal(filterChips(EDUCATION_LEVELS, '', '').length, 15);
});

test('the selected chip stays visible while filtering', () => {
  const codes = filterChips(EDUCATION_LEVELS, 'hs', 'PG').map((c) => c.code);
  assert.deepEqual(codes, ['HS', 'HU', 'HG', 'PG']);
});

test('chipSub drops the leading code from the paper label', () => {
  const p = TOILET_FACILITIES.find((t) => t.code === 'P');
  assert.equal(chipSub(p), 'Pour/flush toilet connected to septic tank');
  assert.equal(chipSub(EDUCATION_LEVELS.find((e) => e.code === 'HG')), 'HS Graduate');
});

// 6 chips in 2 rows of 3, each 80 x 64, 8 px gaps
const rect = (col, row) => ({ left: col * 88, top: row * 72, width: 80, height: 64 });
const grid = [rect(0, 0), rect(1, 0), rect(2, 0), rect(0, 1), rect(1, 1), rect(2, 1)];

test('arrow down and up move by one row in the same column', () => {
  assert.equal(gridNeighbor(grid, 1, 'down'), 4);
  assert.equal(gridNeighbor(grid, 4, 'up'), 1);
  assert.equal(gridNeighbor(grid, 0, 'down'), 3);
});

test('arrow keys stay put at the top and bottom edges', () => {
  assert.equal(gridNeighbor(grid, 2, 'up'), 2);
  assert.equal(gridNeighbor(grid, 5, 'down'), 5);
});

test('a short last row picks the closest chip', () => {
  const short = [rect(0, 0), rect(1, 0), rect(2, 0), rect(0, 1)];
  assert.equal(gridNeighbor(short, 2, 'down'), 3);
  assert.equal(gridNeighbor(short, 3, 'up'), 0);
});
