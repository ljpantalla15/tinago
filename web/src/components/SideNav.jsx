import { Fragment } from 'react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';

const itemClass = (isActive) => (isActive
  ? 'bg-[var(--blue-soft)] text-primary before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r before:bg-primary'
  : 'text-foreground hover:bg-muted');

/** Link list used by the Admin menu sheet on phones. */
export function NavList({ items, onNavigate }) {
  return (
    <ul className="space-y-1">
      {items.map(({ to, label, icon: Glyph, end }) => (
        <li key={to}>
          <NavLink to={to} end={end} data-tour={to} onClick={onNavigate} className={({ isActive }) => cn('relative flex min-h-12 items-center gap-3 rounded-md px-4 font-bold', itemClass(isActive))}>
            <Glyph size={20} strokeWidth={2} aria-hidden="true" />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Left menu (BUILD_PLAN.md 5.3). Hidden on phones, icon over label on tablets, full rows from 1280 px. */
export function SideNav({ items }) {
  return (
    <nav aria-label="Main" className="app-nav sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[92px] shrink-0 overflow-y-auto border-r border-border bg-background p-2 md:block xl:w-60 xl:p-3" data-side-nav>
      {items.map(({ to, label, icon: Glyph, end, section }) => (
        <Fragment key={to}>
          {section && <p className="mt-3 border-t border-border pt-3 text-xs font-bold text-muted-foreground max-xl:sr-only xl:px-3 xl:pb-1">{section}</p>}
          <NavLink
            to={to}
            end={end}
            data-tour={to}
            className={({ isActive }) => cn('relative mb-1 flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-bold transition-colors xl:min-h-10 xl:flex-row xl:justify-start xl:gap-3 xl:px-3 xl:text-sm', itemClass(isActive))}
          >
            <Glyph size={20} strokeWidth={2} aria-hidden="true" />
            {label}
          </NavLink>
        </Fragment>
      ))}
    </nav>
  );
}
