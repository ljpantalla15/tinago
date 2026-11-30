import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { session, mockApi } from './helpers.js';

// The blank Household Profiling Form (BUILD_PLAN.md 9). The PDF lands in docs/forms for a side-by-side look at the paper scan.
const OUT = path.resolve(process.cwd(), '../docs/forms');

test.beforeEach(async ({ page }) => {
  await session(page);
  await mockApi(page);
});

test('the blank form has the paper columns, 13 rows, red required headers, and every legend', async ({ page }) => {
  await page.goto('/print/household/blank');
  await expect(page.locator('[data-print-page]')).toHaveCount(1);
  expect(await page.locator('[data-form-table] col').count()).toBe(27);
  const widths = await page.locator('[data-form-table] col').evaluateAll((cols) => cols.map((c) => Number(c.dataset.w)));
  expect(Math.round(widths.reduce((a, b) => a + b, 0) * 10) / 10).toBe(310.2);
  await expect(page.locator('[data-form-row]')).toHaveCount(13);
  // 27 columns: 21 single-row headers + 2 group headers + 6 sub headers
  await expect(page.locator('[data-form-table] thead th')).toHaveCount(29);
  await expect(page.locator('th[data-group="names"]')).toContainText('Name of Household Members');
  await expect(page.locator('th[data-group="wra"]')).toContainText('Women of Reproductive Age');
  const red = await page.locator('th[data-col="1"] .pf-req').evaluate((e) => getComputedStyle(e).color);
  expect(red).toBe('rgb(155, 28, 28)');
  const plain = await page.locator('th[data-col="12"] span').first().evaluate((e) => getComputedStyle(e).color);
  expect(plain).toBe('rgb(0, 0, 0)');
  await expect(page.locator('th[data-col="26"]')).toContainText('Type of Toilet Facility*');
  await expect(page.locator('[data-legend]')).toHaveCount(10);
  await expect(page.locator('[data-legend="Educational Attainment"]')).toContainText('PG - Postgrad/Masteral/Doctorate');
  await expect(page.locator('[data-legend="Civil Status"]')).toContainText('SP - Separated');
  await expect(page.locator('[data-legend="Type of Water Source"]')).toContainText('Lv III - Waterworks system or individual house connection');
  await expect(page.locator('[data-legend="Type of Toilet Facility"]')).toContainText('Unsanitary Toilet');
  await expect(page.locator('.pf-confidential')).toContainText('Data Privacy Act');
  await expect(page.locator('[data-quarter]')).toHaveCount(4);
});

test('the PDF is one page of 330.2 x 215.9 mm and the layout fits the page', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one PDF is enough');
  await page.goto('/print/household/blank');
  await page.emulateMedia({ media: 'print' });
  const fit = await page.evaluate(() => {
    const pg = document.querySelector('[data-print-page]');
    const mm = (px) => px * 25.4 / 96;
    return { width: mm(pg.getBoundingClientRect().width), contentHeight: mm(pg.scrollHeight), boxHeight: mm(pg.getBoundingClientRect().height) };
  });
  expect(fit.width).toBeCloseTo(310.2, 0);
  expect(fit.contentHeight).toBeLessThanOrEqual(195.9 + 0.3); // nothing is cut off at the bottom of the page
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'blank-output.pdf');
  writeFileSync(file, pdf);
  const text = readFileSync(file, 'latin1');
  expect((text.match(/\/Type\s*\/Page[^s]/g) || []).length).toBe(1);
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  expect(Number(box[1])).toBeCloseTo(936.0, 0); // 330.2 mm
  expect(Number(box[2])).toBeCloseTo(612.0, 0); // 215.9 mm
  try {
    execFileSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', '-singlefile', file, path.join(OUT, 'blank-output-page1')]);
  } catch { /* pdftoppm is optional */ }
});
