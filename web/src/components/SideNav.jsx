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
            className={({ isActive }) => cn(
              'flex min-h-12 items-center gap-3 rounded-full px-4 font-bold',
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

/** Desktop navigation in the header (BUILD_PLAN.md 5.3). Hidden on phones. */
export function SideNav({ items }) {
  return (
    <nav aria-label="Main" className="order-last hidden basis-full overflow-x-auto print:hidden md:block xl:order-none xl:basis-auto" data-side-nav>
      <ul className="flex gap-1 xl:justify-center">
        {items.map(({ to, label, icon: Glyph, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              data-tour={to}
              className={({ isActive }) => cn(
                'flex min-h-12 items-center gap-2 whitespace-nowrap rounded-full px-3 font-bold focus-visible:outline-primary-foreground',
                isActive ? 'bg-background text-primary' : 'text-primary-foreground hover:bg-primary-foreground/10',
              )}
            >
              <Glyph size={20} strokeWidth={2} aria-hidden="true" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
