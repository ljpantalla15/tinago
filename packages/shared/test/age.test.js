import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { ageYears, ageMonths, ageRiskGroup, formatAge, inMasterlist } from '../src/index.js';

test('age helpers on known dates', () => {
  assert.equal(ageYears('1990-04-12', '2026-11-30'), 36);
  assert.equal(ageMonths('1990-04-12', '2026-11-30'), 7);
  assert.equal(formatAge('1990-04-12', '2026-11-30'), '36y 7m');
  assert.equal(ageYears('2024-02-29', '2025-02-28'), 0);
  assert.equal(ageYears('2024-02-29', '2025-03-01'), 1);
});

test('age risk group boundaries', () => {
  const asOf = '2026-11-30';
  assert.equal(ageRiskGroup('2026-11-30', asOf), 'N');
  assert.equal(ageRiskGroup('2026-11-02', asOf), 'N'); // 28 days
  assert.equal(ageRiskGroup('2026-11-01', asOf), 'I'); // 29 days
  assert.equal(ageRiskGroup('2025-11-30', asOf), 'PSAC');
  assert.equal(ageRiskGroup('2021-12-01', asOf), 'PSAC');
  assert.equal(ageRiskGroup('2021-11-30', asOf), 'SAC');
  assert.equal(ageRiskGroup('2016-11-30', asOf), 'AD');
  assert.equal(ageRiskGroup('2006-11-30', asOf), 'A');
  assert.equal(ageRiskGroup('1966-11-30', asOf), 'SC');
  assert.equal(ageRiskGroup('1966-12-01', asOf), 'A');
});

test('masterlist rules', () => {
  const asOf = '2026-11-30';
  assert.equal(inMasterlist('SENIOR_CITIZEN', { birth_date: '1966-11-30' }, asOf), true);
  assert.equal(inMasterlist('SENIOR_CITIZEN', { birth_date: '1966-12-01' }, asOf), false);
  assert.equal(inMasterlist('UNDER_FIVE', { birth_date: '2021-12-01' }, asOf), true);
  assert.equal(inMasterlist('UNDER_FIVE', { birth_date: '2021-11-30' }, asOf), false);
  assert.equal(inMasterlist('PREGNANT', { birth_date: '1990-01-01', is_pregnant: true }, asOf), true);
  assert.equal(inMasterlist('PWD', { birth_date: '1990-01-01', is_pwd: false }, asOf), false);
  assert.throws(() => inMasterlist('OTHER', {}, asOf));
});

// Compare JS against the SQL functions for 1,000 generated birth dates.
const url = process.env.DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url, max: 1 }) : null;
after(async () => { if (pool) await pool.end(); });

test('JS matches SQL age functions for 1,000 generated birth dates', { skip: !url && 'Set DATABASE_URL to run the SQL comparison' }, async () => {
  let seed = 12345;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const asOf = '2026-11-30';
  const asOfDay = Date.UTC(2026, 10, 30) / 86400000;
  const dates = [];
  for (let i = 0; i < 1000; i += 1) {
    // Mix of recent births (newborn/infant edges) and the full 1900 to today range.
    const back = i % 4 === 0 ? Math.floor(rand() * 400) : Math.floor(rand() * 120 * 365);
    dates.push(new Date((asOfDay - back) * 86400000).toISOString().slice(0, 10));
  }
  dates.push('2024-02-29', '2000-02-29', '1966-11-30', '2021-11-30', '2026-11-02', '2026-11-01');
  const { rows } = await pool.query(
    `SELECT d::text AS d, age_years(d::date, $2::date) AS y, age_months(d::date, $2::date) AS m,
            age_risk_group(d::date, $2::date) AS g
       FROM unnest($1::text[]) AS d`,
    [dates, asOf],
  );
  assert.equal(rows.length, dates.length);
  for (const r of rows) {
    assert.equal(ageYears(r.d, asOf), r.y, `years ${r.d}`);
    assert.equal(ageMonths(r.d, asOf), r.m, `months ${r.d}`);
    assert.equal(ageRiskGroup(r.d, asOf), r.g, `group ${r.d}`);
  }
});
