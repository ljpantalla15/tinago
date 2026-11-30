// Pure helpers for ChipGroup (BUILD_PLAN.md 5.4). No DOM, so Vitest runs them in plain Node.

/** Lists this long get a filter box above the grid. Education has 15, religion 16. */
export const FILTER_THRESHOLD = 12;
export const needsFilter = (items, threshold = FILTER_THRESHOLD) => items.length >= threshold;

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Chips that match the typed text, in paper legend order. Matches the code, the screen label,
 * the paper label, and the printed code. The selected chip always stays visible.
 */
export function filterChips(items, query, selected) {
  const q = norm(query);
  if (!q) return items;
  return items.filter((it) => it.code === selected
    || [it.code, it.label, it.paper_label, it.print_code].some((f) => norm(f).includes(q)));
}

/** Paper label without its leading "CODE - " (the code is already the chip face). */
export function chipSub(item) {
  const text = item.paper_label || item.label || '';
  const m = /^[^-]{1,6} - (.+)$/.exec(text);
  return m ? m[1] : text;
}

/**
 * Index of the chip to focus after an ArrowUp or ArrowDown press, by screen position.
 * `rects` are {left, top, width, height} for each visible chip. Picks the nearest row
 * above or below, then the chip whose center is closest horizontally. Stays put at an edge.
 */
export function gridNeighbor(rects, index, direction) {
  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const here = center(rects[index]);
  const rowGap = rects[index].height / 2;
  const candidates = rects
    .map((r, i) => ({ i, c: center(r) }))
    .filter(({ c }) => (direction === 'down' ? c.y > here.y + rowGap : c.y < here.y - rowGap));
  if (!candidates.length) return index;
  const nearestY = candidates.reduce((best, { c }) => (
    Math.abs(c.y - here.y) < Math.abs(best - here.y) ? c.y : best
  ), candidates[0].c.y);
  const row = candidates.filter(({ c }) => Math.abs(c.y - nearestY) <= rowGap);
  return row.reduce((best, cur) => (Math.abs(cur.c.x - here.x) < Math.abs(best.c.x - here.x) ? cur : best)).i;
}
