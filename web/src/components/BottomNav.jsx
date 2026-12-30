import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Phone tab bar: five tabs, docked to the bottom edge (BUILD_PLAN.md 5.3). */
export function BottomNav({ items }) {
  return (
    <nav aria-label="Main" className="app-nav fixed inset-x-0 bottom-0 z-40 grid grid-cols-[1fr_1.3fr_1.2fr_1fr_1fr] border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden" data-bottom-nav>
      {items.map(({ to, label, icon: Glyph, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          data-tour={to}
          className={({ isActive }) => cn('relative flex h-16 min-w-0 flex-col items-center justify-center gap-1 text-xs font-bold', isActive ? 'text-primary before:absolute before:inset-x-3 before:top-0 before:h-[3px] before:rounded-b before:bg-primary' : 'text-muted-foreground')}
        >
          <Glyph size={24} strokeWidth={2} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
