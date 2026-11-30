import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { session, mockApi, openBhw, passGate, seedLocal } from './helpers.js';

// Long text on the printed form (BUILD_PLAN.md 9): words wrap to a new line, a word that is still too wide gets a smaller
// font, and no letter is cut off. Generated data only.
const H = { uuid: '11111111-1111-4111-8111-111111111111', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', address_line: 'Riverside St.', water_source_code: 'LV3', toilet_facility_code: 'P', is_4ps_household: true, fourps_household_id: '4PS-1234567-ABCDEF', reviewed_by_name: 'Maria Santos, RM', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const mem = (n, over = {}) => ({ uuid: `a${String(n).padStart(7, '0')}-1111-4111-8111-111111111111`, household_uuid: H.uuid, last_name: 'Reyes', first_name: `Member${n}`, middle_name: null, relation_to_head: 'OTHER', relation_other: 'Relative', birth_date: '1995-01-01', sex: 'M', civil_status_code: 'S', education_code: 'HG', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...over });
const MEMBERS = [
  mem(1, { last_name: 'Dela Cruz-Villanueva', first_name: 'Maria Concepcion Anastacia', middle_name: 'Hernandez-Montenegro', relation_to_head: 'HEAD', relation_other: undefined, occupation: 'Agricultural equipment technician', philhealth_id: '012345678901', medical_conditions: [{ condition_code: 'O', other_specify: 'Chronic obstructive pulmonary disease' }] }),
  mem(2, { last_name: 'Supercalifragilisticexpialidocious', first_name: 'Bartholomew', middle_name: 'Q', relation_to_head: 'OTHER', relation_other: 'Grandchild in law', occupation: 'Self-employed', sex: 'F', is_pregnant: true, lmp_date: '2026-09-02', uses_fp: true, fp_method_code: 'IMP', fp_status_code: 'CU' }),
  ...Array.from({ length: 4 }, (_, i) => mem(i + 3)),
];
const outDir = path.resolve(process.cwd(), '../docs/forms');

test('long names and values wrap or shrink, and nothing is cut off', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one PDF is enough');
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await seedLocal(page, { households: [H], residents: MEMBERS });
  await page.reload();
  await passGate(page);
  await page.goto(`/print/household/${H.uuid}`);
  await passGate(page);
  await expect(page.locator('[data-form-row]').first()).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);

  // Every cell's text fits its box: no side overflow, and no more height than the cell has.
  const bad = await page.evaluate(() => {
    const MM = 96 / 25.4;
    const out = [];
    document.querySelectorAll('.pf-fit').forEach((el) => {
      if (!el.textContent.trim()) return;
      const cell = el.parentElement;
      const cs = getComputedStyle(cell);
      const avail = (cell.tagName === 'TH' ? 14 * cell.rowSpan : 6.4) * MM - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const wide = el.scrollWidth > el.clientWidth + 1;
      const tall = el.scrollHeight > avail + 0.5;
      if (wide || tall) out.push({ text: el.textContent.slice(0, 40), wide, tall, w: el.scrollWidth, cw: el.clientWidth, h: el.scrollHeight, avail });
    });
    return out;
  });
  expect(bad).toEqual([]);

  // The page still fits: nothing is pushed below the bottom edge.
  const fit = await page.evaluate(() => { const pg = document.querySelector('[data-print-page]'); return pg.scrollHeight * 25.4 / 96; });
  expect(fit).toBeLessThanOrEqual(195.9 + 0.3);

  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'household-long-text.pdf');
  writeFileSync(file, pdf);
  try { execFileSync('pdftoppm', ['-png', '-r', '200', '-f', '1', '-l', '1', '-singlefile', file, path.join(outDir, 'household-long-text-page1')]); } catch { /* optional */ }
});
