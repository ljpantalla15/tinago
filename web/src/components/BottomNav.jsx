import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Phone bottom bar: five tabs, 24 px icons, labels under them (BUILD_PLAN.md 5.3). */
export function BottomNav({ items }) {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] print:hidden md:hidden" data-bottom-nav>
      {items.map(({ to, label, icon: Glyph, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          data-tour={to}
          className={({ isActive }) => cn(
            'group flex min-h-16 flex-col items-center justify-center gap-1 text-xs',
            isActive ? 'font-bold text-primary' : 'text-foreground',
          )}
        >
          <span className="flex h-8 w-14 items-center justify-center rounded-full group-aria-[current=page]:bg-primary group-aria-[current=page]:text-primary-foreground">
            <Glyph size={24} strokeWidth={2} aria-hidden="true" />
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
