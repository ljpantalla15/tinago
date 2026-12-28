import { Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Icon } from '@/lib/icons';
import { SyncChip } from '@/components/SyncChip';

/** Household card: number, head, zone, member count, last visit, sync state (BUILD_PLAN.md 5.5). */
export function HouseholdCard({ household: h, sync = 'synced' }) {
  return (
    <Link to={`/households/${h.id}`} className="block rounded-xl focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-primary" data-household-card>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted text-xl font-bold text-primary">
              {(h.head_name || '?').charAt(0)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold">{h.head_name || 'No head recorded'}</p>
              <p className="text-sm tabular-nums">{h.household_no}</p>
            </div>
            <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-primary" />
          </div>
          <p className="text-sm">
            {h.zone_name}{h.address_line ? `, ${h.address_line}` : ''} &middot; {h.member_count} {h.member_count === 1 ? 'member' : 'members'}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <p className="text-sm">Last visit <span className="whitespace-nowrap font-bold tabular-nums">{h.date_of_visit}</span></p>
            <SyncChip state={sync} />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
