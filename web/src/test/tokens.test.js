import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
const token = (name) => {
  const m = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css);
  assert.ok(m, `token --${name} missing from tokens.css`);
  return m[1];
};

const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('brand colors match BUILD_PLAN.md 5.2', () => {
  assert.equal(token('blue').toUpperCase(), '#13307F');
  assert.equal(token('yellow').toUpperCase(), '#FFCA0A');
  assert.equal(token('paper').toUpperCase(), '#FFFFFF');
  assert.equal(token('ink').toUpperCase(), '#0B1A45');
  assert.equal(token('mist').toUpperCase(), '#EEF1FA');
  assert.equal(token('brick').toUpperCase(), '#B3261E');
});

test('programme colors come from the Naga City logo', () => {
  assert.equal(token('senior').toUpperCase(), '#432373');
  assert.equal(token('child').toUpperCase(), '#00C8C8');
  assert.equal(token('maternal').toUpperCase(), '#F63A1F');
});

test('only two brand colors: Blue and Yellow', () => {
  assert.ok(!/--(field-green|marigold|teal|navy-brand)\s*:/.test(css));
});

test('text contrast is 7:1 or better (AAA): Ink on Paper, Mist, Yellow; white on Blue', () => {
  assert.ok(contrast(token('ink'), token('paper')) >= 7);
  assert.ok(contrast(token('ink'), token('mist')) >= 7);
  assert.ok(contrast(token('ink'), token('yellow')) >= 7);
  assert.ok(contrast(token('paper'), token('blue')) >= 7);
});

test('white on Brick is at least 4.5:1 (AA). Brick is for errors only, bold text', () => {
  assert.ok(contrast(token('paper'), token('brick')) >= 4.5);
});

test('programme badge text (ink on tint) is at least 4.5:1', () => {
  for (const name of ['senior', 'child', 'maternal', 'pwd']) {
    const ratio = contrast(token(`${name}-ink`), token(`${name}-tint`));
    assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}`);
  }
});
