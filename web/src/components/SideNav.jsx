import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Link list used by the desktop sidebar and by the Admin menu sheet on phones. */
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
            className={({ isActive }) => cn(
              'flex min-h-12 items-center gap-3 rounded-lg px-3 font-bold',
              isActive ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted',
            )}
          >
            <Glyph size={20} strokeWidth={2} aria-hidden="true" />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Desktop left sidebar (BUILD_PLAN.md 5.3). Hidden on phones. */
export function SideNav({ items, brand }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-4 border-r border-border bg-background p-4 print:hidden md:flex" data-side-nav>
      {brand}
      <nav aria-label="Main" className="flex-1 overflow-y-auto">
        <NavList items={items} />
      </nav>
    </aside>
  );
}
