import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Link list used by the Admin menu sheet on phones. */
export function NavList({ items, onNavigate }) {
  return (
    <ul className="space-y-1">
      {items.map(({ to, label, icon: Glyph, end }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={end}
            data-tour={to}
            onClick={onNavigate}
            className={({ isActive }) => cn('flex min-h-12 items-center gap-3 rounded-full px-4 font-bold', isActive ? 'bg-[var(--blue-soft)] text-primary' : 'text-foreground hover:bg-muted')}
          >
            <Glyph size={20} strokeWidth={2} aria-hidden="true" />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Desktop menu: one row across the top (BUILD_PLAN.md 5.3). Hidden on phones. The longer Admin menu needs 1024 px; below that Admin uses the menu sheet. */
export function TopNav({ items, className }) {
  return (
    <nav aria-label="Main" className={cn('hidden min-w-0 flex-1 justify-start gap-1 overflow-x-auto p-1 lg:justify-center', className)} data-top-nav>
      {items.map(({ to, label, icon: Glyph, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          data-tour={to}
          className={({ isActive }) => cn('flex min-h-12 shrink-0 items-center gap-2 rounded-full px-3 text-[0.9375rem] font-bold transition-colors', isActive ? 'bg-[var(--blue-soft)] text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
        >
          <Glyph size={20} strokeWidth={2} aria-hidden="true" className="hidden xl:block" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
