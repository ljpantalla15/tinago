// Ports of the SQL functions age_years(), age_months(), age_risk_group() and the
// masterlist() rules in database/01_schema.sql. Dates are 'YYYY-MM-DD' strings
// or Date objects (read as UTC calendar dates), so results do not depend on the
// phone's time zone.

function parts(d) {
  if (d instanceof Date) return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
  if (!m) throw new Error(`Invalid date: ${d}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const dayNumber = ([y, m, d]) => Math.floor(Date.UTC(y, m - 1, d) / 86400000);

/** Today as a UTC calendar date string. Pass an explicit date in tests. */
export function todayString(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function ageYears(birth, asOf = todayString()) {
  const [by, bm, bd] = parts(birth);
  const [ay, am, ad] = parts(asOf);
  let years = ay - by;
  if (am < bm || (am === bm && ad < bd)) years -= 1;
  return years;
}

export function ageMonths(birth, asOf = todayString()) {
  const [, bm, bd] = parts(birth);
  const [, am, ad] = parts(asOf);
  let months = am - bm - (ad < bd ? 1 : 0);
  months %= 12;
  if (months < 0) months += 12;
  return months;
}

export function ageDays(birth, asOf = todayString()) {
  return dayNumber(parts(asOf)) - dayNumber(parts(birth));
}

/** N, I, PSAC, SAC, AD, A, SC. Same result as SQL age_risk_group(). */
export function ageRiskGroup(birth, asOf = todayString()) {
  if (!birth) return null;
  if (ageDays(birth, asOf) <= 28) return 'N';
  const y = ageYears(birth, asOf);
  if (y < 1) return 'I';
  if (y <= 4) return 'PSAC';
  if (y <= 9) return 'SAC';
  if (y <= 19) return 'AD';
  if (y <= 59) return 'A';
  return 'SC';
}

/** Age as the paper writes it, for example `36y 7m`. */
export function formatAge(birth, asOf = todayString()) {
  if (!birth) return '';
  return `${ageYears(birth, asOf)}y ${ageMonths(birth, asOf)}m`;
}
