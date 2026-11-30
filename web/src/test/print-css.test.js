import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { COLUMNS, TABLE_WIDTH_MM, ROWS_PER_PAGE } from '../print/columns.js';

test('the 27 column widths add up to the 310.2 mm table', () => {
  expect(COLUMNS).toHaveLength(27);
  expect(COLUMNS.map((c) => c.n)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
  expect(Math.round(COLUMNS.reduce((n, c) => n + c.w, 0) * 10) / 10).toBe(TABLE_WIDTH_MM);
  expect(ROWS_PER_PAGE).toBe(13);
});

test('the print stylesheet uses mm and pt only', () => {
  const css = readFileSync(new URL('../styles/print.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).not.toMatch(/\d(px|rem|em|vw|vh|%)\b/);
  expect(css).toContain('330.2mm 215.9mm');
});
