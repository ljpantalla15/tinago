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

// Navigation by role (BUILD_PLAN.md 5.3). BHW: five phone tabs. Admin: sidebar on desktop, menu sheet on phones.
const RESIDENTS = { to: '/residents', label: 'Residents', icon: Icon.Residents };
const ME = { to: '/me', label: 'Me', icon: Icon.Me };
const NAV = {
  BHW: [
    { to: '/', label: 'Round', icon: Icon.Round, end: true },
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
    { to: '/users', label: 'Users', icon: Icon.Users },
    { to: '/devices', label: 'Devices', icon: Icon.Devices },
    { to: '/audit', label: 'Audit', icon: Icon.History },
    ME,
  ],
};

// Extra desktop-only link for BHW until the households screen carries its own Add button (T12).
const BHW_DESKTOP_EXTRA = [{ to: '/households/new', label: 'Add household', icon: Icon.AddHousehold }];

const TITLES = [
  ['/households/new', 'Add household'], ['/households/', 'Household'], ['/households', 'Households'], ['/residents', 'Residents'], ['/masterlists', 'Lists'], ['/users', 'Users'],
  ['/rounds', 'Rounds'], ['/devices', 'Devices'], ['/audit', 'Audit'], ['/me', 'Me'], ['/attention', 'Needs attention'], ['/requests', 'Data requests'], ['/help', 'Help'], ['/round', 'Round'], ['/', 'Round'],
];
const titleFor = (pathname) => (TITLES.find(([p]) => (p === '/' ? pathname === '/' : pathname.startsWith(p))) || ['', 'Barangay Tinago'])[1];

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-3" aria-label="Barangay Tinago Health Center, home">
      <span className="rounded-xl bg-background p-1"><HealthMark size={36} /></span>
      <span className="leading-tight"><strong className="block">Tinago Health Center</strong><span className="text-sm">Naga City</span></span>
    </Link>
  );
}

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
  const sideItems = isAdmin ? items : [...items.slice(0, -1), ...BHW_DESKTOP_EXTRA, ME];

  return (
    <div className="flex min-h-screen bg-muted text-foreground print:bg-background" data-app-shell={user.role}>
      <SideNav items={sideItems} brand={<Brand />} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            {isAdmin && (
              <Button variant="outline" size="icon" className="md:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
                <Icon.More size={20} strokeWidth={2} aria-hidden="true" />
              </Button>
            )}
            {!isAdmin && <span className="md:hidden"><HealthMark size={40} /></span>}
            <h1 className="text-lg font-bold leading-tight md:text-2xl" data-screen-title>{titleFor(pathname)}</h1>
          </div>
          <SyncBadge />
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

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-24 pt-5 md:px-6 md:pb-10 md:pt-8">
          <div className="page">{isAdmin ? <><Outlet /><Tour /></> : <LocalGate user={user}><Outlet /><Tour /></LocalGate>}</div>
          {/* Phones show this on Me only, so work screens keep the space. */}
          <footer className={cn('app-foot', pathname !== '/me' && 'max-md:hidden')}>
            <button type="button" onClick={() => setPrivacyOpen(true)}>Data privacy notice</button>
            <span>Resident records are confidential. Use them for health center work only.</span>
          </footer>
        </main>

        {!isAdmin && <BottomNav items={items} />}
      </div>
    </div>
  );
}
