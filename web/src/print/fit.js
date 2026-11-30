// Fit text to its cell on the printed form (BUILD_PLAN.md 9). No letter is ever cut off.
// 1. Words wrap onto a new line at spaces and hyphens. 2. A word that is still too wide, or a cell with too many lines,
// gets a smaller font for that cell only (--pf-s, a scale from 1 down to the minimum). 3. At the minimum, a word that
// still does not fit is broken between letters, so it is shown in full.
export const SCALE_STEP = 0.04;
export const MIN_SCALE = { th: 0.5, td: 0.55 };
export const MIN_HINT_SCALE = 0.6; // the small print under a header shrinks less than its title, so it stays legible
export const HEADER_ROW_MM = 14;
export const BODY_ROW_MM = 6.4;
const MM = 96 / 25.4;

const pad = (cs, a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);

/** Pure rule used by the loop and the unit test: does this measured box fit? */
export function fits({ scrollWidth, clientWidth, scrollHeight }, availHeight) {
  return scrollWidth <= clientWidth + 1 && scrollHeight <= availHeight + 0.5;
}

/** Scales to try, from full size down to the minimum. */
export function scaleSteps(min) {
  const out = [];
  for (let s = 1; s >= min - 1e-9; s -= SCALE_STEP) out.push(Math.round(s * 100) / 100);
  return out;
}

/** Fit one `.pf-fit` element inside its table cell. Returns the scale used. */
export function fitCell(el) {
  const cell = el.parentElement;
  const cs = getComputedStyle(cell);
  const isHead = cell.tagName === 'TH';
  const rows = isHead ? (cell.rowSpan || 1) : 1;
  const availHeight = (isHead ? HEADER_ROW_MM * rows : BODY_ROW_MM) * MM - pad(cs, 'paddingTop', 'paddingBottom');
  el.classList.remove('pf-break');
  let used = 1;
  let ok = false;
  const hints = el.querySelectorAll('.pf-hint');
  hints.forEach((h) => h.classList.remove('pf-break'));
  for (const s of scaleSteps(MIN_SCALE[isHead ? 'th' : 'td'])) {
    el.style.setProperty('--pf-s', String(s));
    el.style.setProperty('--pf-h', String(Math.max(s, MIN_HINT_SCALE)));
    used = s;
    if (fits(el, availHeight)) { ok = true; break; }
  }
  if (!ok && hints.length) { // last resort for the small print: break a long word between letters
    hints.forEach((h) => h.classList.add('pf-break'));
    ok = fits(el, availHeight);
  }
  if (!ok) el.classList.add('pf-break'); // last resort: break between letters rather than cut
  if (used === 1) { el.style.removeProperty('--pf-s'); el.style.removeProperty('--pf-h'); }
  return used;
}

/** Fit every cell under `root`. Safe to run again, for example before printing. */
export function fitAll(root) {
  if (!root) return;
  root.querySelectorAll('.pf-fit').forEach((el) => {
    if (el.textContent.trim() === '') return;
    fitCell(el);
  });
}
