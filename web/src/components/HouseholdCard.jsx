import { Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Icon } from '@/lib/icons';
import { SyncChip } from '@/components/SyncChip';

/** Household card: number, head, zone, member count, last visit, sync state (BUILD_PLAN.md 5.5). */
export function HouseholdCard({ household: h, sync = 'synced' }) {
  return (
    <Link to={`/households/${h.id}`} className="block rounded-xl focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-primary" data-household-card>
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold tabular-nums">{h.household_no}</p>
              <p className="truncate text-lg font-bold">{h.head_name || 'No head recorded'}</p>
            </div>
            <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="mt-1 shrink-0" />
          </div>
          <p>
            {h.zone_name}{h.address_line ? `, ${h.address_line}` : ''} &middot; {h.member_count} {h.member_count === 1 ? 'member' : 'members'}
            {' '}&middot; Last visit <span className="whitespace-nowrap tabular-nums">{h.date_of_visit}</span>
          </p>
          <SyncChip state={sync} />
        </CardContent>
      </Card>
    </Link>
  );
}
