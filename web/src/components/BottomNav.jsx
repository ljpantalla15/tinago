import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Phone tab bar: a floating pill with five tabs (BUILD_PLAN.md 5.3). */
export function BottomNav({ items }) {
  return (
    <nav aria-label="Main" className="app-nav shadow-float fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 grid grid-cols-[1fr_1.45fr_1.3fr_1fr_1fr] rounded-full bg-background/95 p-1.5 backdrop-blur md:hidden" data-bottom-nav>
      {items.map(({ to, label, icon: Glyph, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          data-tour={to}
          className={({ isActive }) => cn('flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-bold', isActive ? 'bg-[var(--blue-soft)] text-primary' : 'text-muted-foreground')}
        >
          <Glyph size={24} strokeWidth={2} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
