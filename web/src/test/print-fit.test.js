import { test, expect } from 'vitest';
import { fits, scaleSteps, MIN_SCALE, MIN_HINT_SCALE, SCALE_STEP } from '../print/fit.js';
import { COLUMNS } from '../print/columns.js';

test('a box fits only when nothing runs past the side or the height', () => {
  expect(fits({ scrollWidth: 50, clientWidth: 50, scrollHeight: 16 }, 16)).toBe(true);
  expect(fits({ scrollWidth: 60, clientWidth: 50, scrollHeight: 10 }, 16)).toBe(false); // a word too wide
  expect(fits({ scrollWidth: 50, clientWidth: 50, scrollHeight: 25 }, 16)).toBe(false); // too many lines
});

test('scales start at full size, step down, and stop at the minimum', () => {
  const s = scaleSteps(MIN_SCALE.td);
  expect(s[0]).toBe(1);
  expect(s.at(-1)).toBeGreaterThanOrEqual(MIN_SCALE.td - 1e-9);
  expect(s.at(-1)).toBeLessThan(MIN_SCALE.td + SCALE_STEP);
  expect(s).toEqual([...s].sort((a, b) => b - a));
});

test('the small print under a header never shrinks below its floor', () => {
  expect(MIN_HINT_SCALE).toBeGreaterThan(MIN_SCALE.th);
});

test('dates stay on one line and digits split between digits', () => {
  const by = (n) => COLUMNS.find((c) => c.n === n);
  for (const n of [1, 8, 21]) expect(by(n).nowrap).toBe(true);
  expect(by(16).breakAny).toBe(true);
});
