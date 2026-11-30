import { printRow, sortMembersForPrint } from '@bhc/shared';
import { isPending } from '../sync/ops.js';

/** Quarter 1 to 4 from a yyyy-mm-dd date, for the tick box. */
export const quarterOf = (date) => (date ? Math.ceil(Number(String(date).slice(5, 7)) / 3) : null);

/**
 * Rows and meta for one household form (BUILD_PLAN.md 9.4, 9.7).
 *   household, members   as read from the phone (members already limited to the people to print)
 *   dateOfVisit          date on the form and the quarter box; '' leaves both blank for the pen
 *   asOf                 date ages are worked out at
 */
export function formFor({ household, members, dateOfVisit, asOf, interviewedBy = '' }) {
  const h = { ...household, date_of_visit: dateOfVisit };
  return {
    rows: sortMembersForPrint(members).map((m) => printRow(h, m, asOf)),
    meta: {
      municipality: household.municipality_city ?? 'Naga City', province: household.province ?? 'Camarines Sur',
      interviewedBy, reviewedBy: household.reviewed_by_name ?? '', dateOfVisit, quarter: quarterOf(dateOfVisit),
      unsynced: isPending(household.household_no),
    },
  };
}
