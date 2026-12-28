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
    <Tag className={cn('flex min-h-[104px] flex-col justify-between gap-2 rounded-[22px] p-4 text-left', selected ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground', className)} {...rest}>
      <span className="flex items-center justify-between gap-2">
        <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full" style={selected ? { background: '#fff', color: 'var(--blue)' } : { background: color, color: '#fff' }}>
          <Glyph size={20} strokeWidth={2} />
        </span>
        <strong className="text-3xl leading-none tracking-tight tabular-nums">{count}</strong>
      </span>
      <span className="font-bold leading-tight">{label}</span>
    </Tag>
  );
}
