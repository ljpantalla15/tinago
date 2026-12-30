import { Icon } from '@/lib/icons';
import { cn } from '@/lib/utils';

// Color and icon for each list (BUILD_PLAN.md 5.2, 5.10). Icons are white on the dark shade of the programme color.
const LOOK = {
  SENIOR_CITIZEN: ['Senior citizens', 'var(--senior-ink)', Icon.Senior],
  UNDER_FIVE: ['Under-five children', 'var(--child-ink)', Icon.UnderFive],
  PREGNANT: ['Pregnant women', 'var(--maternal-ink)', Icon.Pregnant],
  PWD: ['Persons with disability', 'var(--pwd-ink)', Icon.Disability],
};

/** Count tile: icon and number on top, list name below. Render as a link or a button through `as`. */
export function ProgrammeTile({ as: Tag = 'button', list, count, selected = false, className, ...rest }) {
  const [label, color, Glyph] = LOOK[list] ?? ['All residents', 'var(--blue)', Icon.Residents];
  return (
    <Tag className={cn('flex min-h-24 flex-col justify-between gap-2 rounded-lg border p-3 text-left transition-colors md:p-4', selected ? 'border-primary bg-[var(--blue-soft)] shadow-[inset_0_0_0_1px_var(--blue)]' : 'border-border bg-card hover:bg-muted', className)} {...rest}>
      <span className="flex items-center justify-between gap-2">
        <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded" style={{ background: color, color: '#fff' }}>
          <Glyph size={20} strokeWidth={2} />
        </span>
        <strong className="text-[1.75rem] leading-8 tabular-nums">{count}</strong>
      </span>
      <span className="font-bold leading-tight">{label}</span>
    </Tag>
  );
}
