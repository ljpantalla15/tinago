import { Badge } from '@/components/ui/badge';
import { Icon } from '@/lib/icons';
import { cn } from '@/lib/utils';

// Sync states, BUILD_PLAN.md 5.6. Words always travel with the color.
const STATES = {
  saved: { variant: 'pending', icon: Icon.SavedOnPhone, label: 'Saved on phone' },
  syncing: { variant: 'pending', icon: Icon.Sync, label: 'Sending', spin: true },
  synced: { variant: 'synced', icon: Icon.Synced, label: 'Synced' },
  conflict: { variant: 'conflict', icon: Icon.NeedsCheck, label: 'Needs your check' },
};

export function SyncChip({ state, className }) {
  const s = STATES[state];
  const Glyph = s.icon;
  return (
    <Badge variant={s.variant} className={cn('gap-1.5', className)} data-sync-state={state}>
      <Glyph size={16} strokeWidth={2} aria-hidden="true" className={s.spin ? 'motion-safe:animate-spin' : undefined} />
      {s.label}
    </Badge>
  );
}

export const SYNC_STATES = Object.keys(STATES);
