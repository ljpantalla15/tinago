import { ageYears } from './age.js';

export const MASTERLIST_KEYS = ['SENIOR_CITIZEN', 'UNDER_FIVE', 'PREGNANT', 'PWD'];

/**
 * Same rules as SQL masterlist(). `resident` needs birth_date, is_pregnant, is_pwd.
 * Returns true when the resident belongs on the list.
 */
export function inMasterlist(category, resident, asOf) {
  switch (category) {
    case 'SENIOR_CITIZEN': return ageYears(resident.birth_date, asOf) >= 60;
    case 'UNDER_FIVE': return ageYears(resident.birth_date, asOf) < 5;
    case 'PREGNANT': return Boolean(resident.is_pregnant);
    case 'PWD': return Boolean(resident.is_pwd);
    default: throw new Error(`Unknown masterlist category: ${category}`);
  }
}

/** Residents on a list, ordered by last name then first name (zone order is the caller's job). */
export function masterlist(category, residents, asOf) {
  return residents
    .filter((r) => r.is_active !== false && inMasterlist(category, r, asOf))
    .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));
}
