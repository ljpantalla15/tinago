import { ageDays, ageYears, ageRiskGroup, todayString } from './age.js';

// Prompts at revisit (BUILD_PLAN.md 8.5). The phone checks each member against the visit date and asks the BHW to confirm.
// Pure rules, so API tests, web tests, and screens give the same answer.

export const PROMPT_CODES = ['PREGNANCY_OUTCOME', 'AGE_GROUP_CHANGED', 'WRA_STARTED', 'WRA_ENDED', 'FP_SUGGEST_CU', 'PHILHEALTH_BLANK', 'TURNED_60'];

const PREGNANCY_WEEKS_LIMIT = 42;
const WRA_FROM = 15; // women of reproductive age: 15 to 49
const WRA_TO = 49;

const isWra = (member, asOf) => member.sex === 'F' && ageYears(member.birth_date, asOf) >= WRA_FROM && ageYears(member.birth_date, asOf) <= WRA_TO;

/**
 * Prompts for one member.
 *   member     birth_date, sex, is_pregnant, lmp_date, fp_status_code, philhealth_id
 *   lastVisit  date of the last visit (yyyy-mm-dd), or null when there is none
 *   visitDate  date of this visit
 * Each prompt: { code, kind: 'ask' | 'suggest' | 'info' | 'reminder', text, ... }.
 * `ask` and `suggest` carry what the screen can offer; the BHW always decides.
 */
export function revisitPrompts(member, { lastVisit = null, visitDate = todayString() } = {}) {
  if (!member?.birth_date) return [];
  const out = [];

  if (member.is_pregnant && member.lmp_date) {
    const days = ageDays(member.lmp_date, visitDate);
    const weeks = Math.floor(days / 7);
    if (days > PREGNANCY_WEEKS_LIMIT * 7) {
      out.push({
        code: 'PREGNANCY_OUTCOME', kind: 'ask', weeks, text: 'Pregnancy outcome?',
        options: [{ code: 'DELIVERED', label: 'Delivered, add newborn' }, { code: 'OTHER', label: 'Other outcome' }],
      });
    }
  }

  if (lastVisit) {
    const before = ageRiskGroup(member.birth_date, lastVisit);
    const now = ageRiskGroup(member.birth_date, visitDate);
    if (before !== now) out.push({ code: 'AGE_GROUP_CHANGED', kind: 'info', from: before, to: now, text: `Age group changed from ${before} to ${now}.` });

    if (member.sex === 'F') {
      const was = isWra(member, lastVisit);
      const is = isWra(member, visitDate);
      if (!was && is) out.push({ code: 'WRA_STARTED', kind: 'info', text: 'Now 15 or older. Show the family planning fields and ask about them.' });
      if (was && !is) out.push({ code: 'WRA_ENDED', kind: 'info', text: 'Now 50 or older. The family planning fields no longer apply.' });
    }

    if (ageYears(member.birth_date, lastVisit) < 60 && ageYears(member.birth_date, visitDate) >= 60) {
      out.push({ code: 'TURNED_60', kind: 'info', text: 'Now 60. This member is on the senior citizen masterlist.' });
    }
  }

  if (member.fp_status_code === 'NA') {
    out.push({ code: 'FP_SUGGEST_CU', kind: 'suggest', text: 'Family planning status was New acceptor at the last visit. Is she still using? Current user fits.', patch: { fp_status_code: 'CU' }, label: 'Set to current user' });
  }

  if (!member.philhealth_id) out.push({ code: 'PHILHEALTH_BLANK', kind: 'reminder', text: 'PhilHealth ID is blank. Ask for it.' });

  return out;
}
