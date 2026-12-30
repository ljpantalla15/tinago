import { Link } from 'react-router-dom';
import { Icon } from '@/lib/icons';
import { SyncChip } from '@/components/SyncChip';
import { Avatar } from '@/components/Avatar';

/** One row in the household list: head, number, zone, member count, last visit, sync state (BUILD_PLAN.md 5.5). */
export function HouseholdCard({ household: h, sync = 'synced' }) {
  return (
    <Link to={`/households/${h.id}`} className="list-row group" data-household-card>
      <Avatar name={h.head_name} />
      <span className="list-row-body md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_auto] md:items-center md:gap-4">
        <span className="block min-w-0">
          <span className="block truncate font-bold">{h.head_name || 'No head recorded'}</span>
          <span className="block truncate text-sm tabular-nums text-muted-foreground">{h.household_no}</span>
        </span>
        <span className="block min-w-0 text-sm text-muted-foreground">
          <span className="block">{h.zone_name}{h.address_line ? `, ${h.address_line}` : ''} &middot; {h.member_count} {h.member_count === 1 ? 'member' : 'members'}</span>
          <span className="block">Visited <span className="whitespace-nowrap tabular-nums">{h.date_of_visit}</span></span>
        </span>
        <span className="mt-2 block md:mt-0 md:w-32"><SyncChip state={sync} /></span>
      </span>
      <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-muted-foreground" />
    </Link>
  );
}
