// Pure helpers for the first-run tour (BUILD_PLAN.md 5.13). No React, so they are easy to test.
export const TOUR_REPLAY_EVENT = 'bhc_tour_replay';
export const tourSeenKey = (userId) => `bhc.tour.seen.${userId}`;

/** Show the tour on its own when neither the server nor this phone says it was seen. */
export function shouldAutoStart({ user, localSeen }) {
  return Boolean(user) && !user.tour_seen_at && !localSeen;
}

/** Next step index, or null after the last one. */
export function nextStep(index, total) {
  return index + 1 < total ? index + 1 : null;
}

/** Previous step index, never below the first. */
export function prevStep(index) {
  return Math.max(0, index - 1);
}

/** The first element for this target that is on screen. Nav links exist twice (phone and desktop), one is hidden. */
export function findTourTarget(root, target) {
  if (!root || !target) return null;
  const els = root.querySelectorAll(`[data-tour="${CSS.escape(target)}"]`);
  return [...els].find((el) => el.getClientRects().length > 0) || null;
}
