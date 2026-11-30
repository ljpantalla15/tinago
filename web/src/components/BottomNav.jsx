import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Phone bottom bar: four tabs, 24 px icons, labels under them (BUILD_PLAN.md 5.3). */
export function BottomNav({ items }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] print:hidden md:hidden" data-bottom-nav>
      {items.map(({ to, label, icon: Glyph, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          data-tour={to}
          className={({ isActive }) => cn(
            'flex min-h-16 flex-col items-center justify-center gap-1 border-t-4 text-[0.8125rem] font-bold',
            isActive ? 'border-t-accent bg-primary text-primary-foreground' : 'border-t-transparent text-foreground',
          )}
        >
          <Glyph size={24} strokeWidth={2} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
