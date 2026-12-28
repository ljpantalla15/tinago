import { Link } from 'react-router-dom';
import { Icon } from '@/lib/icons';
import { useOnline } from '@/lib/useOnline';
import { useSyncState } from '@/sync/instance';
import { cn } from '@/lib/utils';

/**
 * Header badge: Online or Offline plus the number of records waiting to sync (BUILD_PLAN.md 5.6).
 * Opens the Me screen, where sync lives. `pending` is the outbox count from the sync engine. A prop overrides it (design page).
 */
export function SyncBadge({ pending: pendingProp, className }) {
  const online = useOnline();
  const { pending: queued } = useSyncState();
  const pending = pendingProp ?? queued;
  const Glyph = online ? Icon.Online : Icon.Offline;
  const label = online ? 'Online' : 'Offline';
  return (
    <Link
      to="/me"
      data-tour="sync"
      data-sync-badge={online ? 'online' : 'offline'}
      aria-label={`${label}, ${pending} waiting to sync. Open Me.`}
      className={cn(
        'flex min-h-12 shrink-0 items-center gap-2 rounded-full px-3 font-bold md:px-4',
        'border text-sm',
        online ? 'border-transparent bg-transparent text-[var(--emerald)]' : 'border-transparent bg-accent text-accent-foreground',
        className,
      )}
    >
      <Glyph size={20} strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
      <span className={pending > 0 ? 'tabular-nums' : 'sr-only'} data-pending-count>{pending}</span>
    </Link>
  );
}
