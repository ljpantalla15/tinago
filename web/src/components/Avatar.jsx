import { cn } from '@/lib/utils';

/** A household with no recorded head has a null name, so null and undefined both give "?". */
export function initials(name) {
  const parts = String(name ?? '').split(/[,\s]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

/** Round contact mark with initials, one quiet color for everyone. */
export function Avatar({ name, className }) {
  return (
    <i aria-hidden="true" className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold not-italic text-muted-foreground', className)}>
      {initials(name)}
    </i>
  );
}
