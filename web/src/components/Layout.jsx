import React, { useState, useEffect } from 'react';
import { Navigate, useLocation, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { PrivacyAcknowledgment, PrivacyNoticeDialog } from './PrivacyNotice.jsx';
import { SyncBadge } from './SyncBadge.jsx';
import { BottomNav } from './BottomNav.jsx';
import { SideNav, NavList } from './SideNav.jsx';
import { LocalGate } from './LocalGate.jsx';
import { Tour } from './Tour.jsx';

/** The Naga City mark. File: public/naga-logo.svg (transparent background). */
export function HealthMark({ size = 18 }) {
  return <img src="/naga-logo.svg" width={size} height={size} alt="" aria-hidden="true" />;
}

// Navigation by role (BUILD_PLAN.md 5.3). BHW: five phone tabs. Tablet and desktop: left menu. Admin on a phone: menu sheet.
const RESIDENTS = { to: '/residents', label: 'Residents', icon: Icon.Residents };
const ME = { to: '/me', label: 'Me', icon: Icon.Me };
const NAV = {
  BHW: [
    { to: '/', label: 'Home', icon: Icon.Home, end: true },
    { to: '/households', label: 'Households', icon: Icon.Households },
    RESIDENTS,
    { to: '/masterlists', label: 'Lists', icon: Icon.Lists },
    ME,
  ],
  ADMIN: [
    { to: '/rounds', label: 'Rounds', icon: Icon.Round },
    { to: '/households', label: 'Households', icon: Icon.Households },
    RESIDENTS,
    { to: '/masterlists', label: 'Lists', icon: Icon.Lists },
    { to: '/users', label: 'Users', icon: Icon.Users, section: 'Manage' },
    { to: '/devices', label: 'Devices', icon: Icon.Devices },
    { to: '/audit', label: 'Audit', icon: Icon.History },
    { ...ME, section: 'Account' },
  ],
};

// The visit round opens from Home on phones. From tablets up it has its own place in the left menu.
const ROUND = { to: '/round', label: 'Round', icon: Icon.Round };

// Forms and settings read better in a narrow column.
const NARROW = /^\/(me|help|requests|attention|households\/new|round\/.+)$/;

const TITLES = [
  ['/households/new', 'Add household'], ['/households/', 'Household'], ['/households', 'Households'], ['/residents', 'Residents'], ['/masterlists', 'Lists'], ['/users', 'Users'],
  ['/rounds', 'Rounds'], ['/devices', 'Devices'], ['/audit', 'Audit'], ['/me', 'Me'], ['/attention', 'Needs attention'], ['/requests', 'Data requests'], ['/help', 'Help'], ['/round/', 'Visit household'], ['/round', 'Round'], ['/', 'Home'],
];
// Path above the title on screens one level down.
const parentOf = (pathname) => (/^\/round\/.+/.test(pathname) ? ['/round', 'Round'] : /^\/households\/.+/.test(pathname) ? ['/households', 'Households'] : /^\/(help|requests|attention)$/.test(pathname) ? ['/me', 'Me'] : null);

const titleFor = (pathname) => (TITLES.find(([p]) => (p === '/' ? pathname === '/' : pathname.startsWith(p))) || ['', 'Barangay Tinago'])[1];

export function Layout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  /* New page: start at the top and close the menu. */
  useEffect(() => { window.scrollTo(0, 0); setMenuOpen(false); }, [pathname]);

  if (!user) return <Navigate to="/login" replace />;
  const isAdmin = user.role === 'ADMIN';
  const items = NAV[user.role] || [];

  const parent = parentOf(pathname);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground" data-app-shell={user.role}>
      <header className="app-nav sticky top-0 z-30 border-b border-border bg-background">
        <div className="flex h-14 w-full items-center gap-2 px-4">
          {isAdmin && (
            <Button variant="ghost" size="icon" className="-ml-2 md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Icon.More size={24} strokeWidth={2} aria-hidden="true" />
            </Button>
          )}
          <Link to="/" className="flex min-h-12 min-w-12 shrink-0 items-center gap-2" aria-label="Barangay Tinago Health Center, home">
            <HealthMark size={32} />
            <span className="font-bold max-[359px]:hidden">Tinago<span className="max-md:hidden"> Health Center</span></span>
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <SyncBadge />
            {!isAdmin && !pathname.startsWith('/households') && (
              <Button asChild className="px-3"><Link to="/households/new" data-add-household aria-label="Add household">
                <Icon.AddHousehold size={20} strokeWidth={2} aria-hidden="true" /><span className="max-md:hidden">Add household</span>
              </Link></Button>
            )}
          </div>
        </div>
      </header>

      {isAdmin && (
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72">
            <SheetHeader>
              <SheetTitle>Menu</SheetTitle>
              <SheetDescription className="sr-only">Go to a screen</SheetDescription>
            </SheetHeader>
            <nav aria-label="Menu" className="mt-4"><NavList items={items} onNavigate={() => setMenuOpen(false)} /></nav>
          </SheetContent>
        </Sheet>
      )}

      <PrivacyAcknowledgment userId={user.id} />
      <PrivacyNoticeDialog isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <div className="flex flex-1 items-start">
      <SideNav items={isAdmin ? items : [items[0], ROUND, ...items.slice(1, -1), { ...ME, section: 'Account' }]} />
      <main className={cn('w-full min-w-0 flex-1 px-4 pt-4 md:px-6 md:pb-8 md:pt-6 xl:px-8', NARROW.test(pathname) ? 'max-w-4xl' : 'max-w-[1440px]', isAdmin ? 'pb-8' : 'pb-24')}>
        {parent && (
          <nav aria-label="Breadcrumb" className="-mt-2 print:hidden">
            <Link to={parent[0]} className="inline-flex min-h-12 items-center gap-1 text-sm font-bold text-primary mouse:min-h-8"><Icon.Back size={20} strokeWidth={2} aria-hidden="true" />{parent[1]}</Link>
          </nav>
        )}
        <h1 className="mb-4 text-2xl font-bold leading-7 print:hidden md:text-[1.75rem] md:leading-8" data-screen-title>{titleFor(pathname)}</h1>
        <div className="page w-full">{isAdmin ? <><Outlet /><Tour /></> : <LocalGate user={user}><Outlet /><Tour /></LocalGate>}</div>
        {/* Phones show this on Me only, so work screens keep the space. */}
        <footer className={cn('app-foot', pathname !== '/me' && 'max-md:hidden')}>
          <button type="button" onClick={() => setPrivacyOpen(true)}>Data privacy notice</button>
          <span>Resident records are confidential. Use them for health center work only.</span>
        </footer>
      </main>
      </div>

      {!isAdmin && <BottomNav items={items} />}
    </div>
  );
}
