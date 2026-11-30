import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Icon } from '@/lib/icons';
import { cn } from '@/lib/utils';
import { SyncChip } from '@/components/SyncChip';
import { HOUSEHOLDS, MEMBERS, LISTS } from './sample';

const NAV = [
  { key: 'round', to: '/design/round', label: 'Round', icon: Icon.Round },
  { key: 'households', to: '/design/households', label: 'Households', icon: Icon.Households },
  { key: 'lists', to: '/design/lists', label: 'Lists', icon: Icon.Lists },
  { key: 'me', to: '/design/me', label: 'Me', icon: Icon.Me },
];

/** Phone frame: white app bar, scrolling content, bottom tab bar. Designed at 360 px (BUILD_PLAN.md 5.3). */
export function PhoneFrame({ active, offline = true, pending = 3, children }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[420px] flex-col bg-background text-foreground" data-phone-screen={active}>
      <header className="flex min-h-16 items-center justify-between gap-3 border-b border-border border-t-4 border-t-primary px-4 py-2">
        <div className="flex items-center gap-3">
          <img src="/naga-logo.svg" alt="Naga City" width="40" height="40" className="shrink-0" />
          <h1 className="text-lg font-bold leading-tight text-primary">Round 2027 Q1</h1>
        </div>
        <Link to="/design/me" className="flex min-h-12 items-center gap-2 rounded-full bg-accent px-4 font-bold text-accent-foreground" aria-label={`${offline ? 'Offline' : 'Online'}, ${pending} waiting to sync`}>
          {offline ? <Icon.Offline size={20} strokeWidth={2} aria-hidden="true" /> : <Icon.Online size={20} strokeWidth={2} aria-hidden="true" />}
          {offline ? 'Offline' : 'Online'}
          <span className="tabular-nums">{pending}</span>
        </Link>
      </header>
      <main className="flex-1 space-y-4 px-4 py-4">{children}</main>
      <nav aria-label="Main" className="sticky bottom-0 grid grid-cols-4 border-t border-border bg-background">
        {NAV.map(({ key, to, label, icon: Glyph }) => (
          <Link
            key={key}
            to={to}
            aria-current={active === key ? 'page' : undefined}
            className={cn('flex min-h-16 flex-col items-center justify-center gap-1 border-t-4 text-[0.8125rem] font-bold', active === key ? 'border-t-accent bg-primary text-primary-foreground' : 'border-t-transparent text-foreground')}
          >
            <Glyph size={24} strokeWidth={2} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function HouseholdCard({ h }) {
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-bold tabular-nums">{h.no}</p>
            <p className="text-lg font-bold">{h.head}</p>
          </div>
          <Icon.Next size={20} strokeWidth={2} aria-hidden="true" />
        </div>
        <p>{h.purok}, {h.street} &middot; {h.members} members &middot; Last visit <span className="tabular-nums">{h.visited}</span></p>
        <SyncChip state={h.sync} />
      </CardContent>
    </Card>
  );
}

export function RoundScreen() {
  return (
    <PhoneFrame active="round">
      <Tabs defaultValue="visit">
        <TabsList className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="visit">To visit (42)</TabsTrigger>
          <TabsTrigger value="nothome">Not home (5)</TabsTrigger>
          <TabsTrigger value="done">Done</TabsTrigger>
        </TabsList>
      </Tabs>
      <h2 className="text-xl font-bold">Purok 1, Riverside St.</h2>
      <div className="space-y-3">
        {HOUSEHOLDS.slice(0, 3).map((h) => <HouseholdCard key={h.no} h={h} />)}
      </div>
      <Button size="field" variant="accent"><Icon.NotHome size={20} strokeWidth={2} aria-hidden="true" />Mark not home</Button>
    </PhoneFrame>
  );
}

export function HouseholdsScreen() {
  return (
    <PhoneFrame active="households">
      <div className="relative">
        <Icon.Search size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <Input aria-label="Search households" placeholder="Search by name or number" className="pl-10" />
      </div>
      <Button size="field"><Icon.AddHousehold size={20} strokeWidth={2} aria-hidden="true" />Add household</Button>
      <div className="space-y-3">
        {HOUSEHOLDS.map((h) => <HouseholdCard key={h.no} h={h} />)}
      </div>
      <h2 className="text-xl font-bold">Members of Dela Cruz</h2>
      <div className="space-y-3">
        {MEMBERS.map((m) => (
          <Card key={m.name}>
            <CardContent className="space-y-2 p-4">
              <p className="text-lg font-bold">{m.name}</p>
              <p className="tabular-nums">Relation {m.rel} &middot; {m.age}</p>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">{m.group}</Badge>
                {m.badges.map(([v, t]) => <Badge key={t} variant={v}>{t}</Badge>)}
              </div>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Revisit ${m.name}`}>
                <Button variant="outline" size="sm"><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />No change</Button>
                <Button variant="outline" size="sm"><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Update</Button>
                <Button variant="outline" size="sm"><Icon.LeftHousehold size={20} strokeWidth={2} aria-hidden="true" />Left</Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </PhoneFrame>
  );
}

export function ListsScreen() {
  return (
    <PhoneFrame active="lists">
      <h2 className="text-xl font-bold">Lists</h2>
      <div className="space-y-3">
        {LISTS.map((l) => (
          <Card key={l.key} className="border-l-[6px]" style={{ borderLeftColor: `var(--${l.variant})` }}>
            <CardContent className="flex min-h-16 items-center justify-between gap-3 p-4">
              <div>
                <p className="text-lg font-bold">{l.label}</p>
                <Badge variant={l.variant} className="mt-1 tabular-nums">{l.count} residents</Badge>
              </div>
              <Icon.Next size={20} strokeWidth={2} aria-hidden="true" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Button size="field" variant="outline"><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print list</Button>
    </PhoneFrame>
  );
}

export function MeScreen() {
  const rows = [
    [Icon.Sync, 'Sync now', 'Last sync 2 hours ago'],
    [Icon.NeedsCheck, 'Needs attention', '1 record needs your check'],
    [Icon.Password, 'Change password', null],
    [Icon.Password, 'Change PIN', null],
    [Icon.Install, 'Install app', null],
  ];
  return (
    <PhoneFrame active="me">
      <h2 className="text-xl font-bold">Me</h2>
      <div className="space-y-1">
        <p className="text-lg font-bold">Demo BHW One</p>
        <p>Barangay health worker, Purok 1</p>
      </div>
      <div className="flex flex-wrap gap-2"><SyncChip state="saved" /><SyncChip state="synced" /></div>
      <ul className="divide-y divide-border border-y border-border">
        {rows.map(([Glyph, label, sub]) => (
          <li key={label}>
            <button type="button" className="flex min-h-14 w-full items-center gap-3 py-2 text-left font-bold">
              <Glyph size={20} strokeWidth={2} aria-hidden="true" />
              <span className="flex-1">{label}{sub && <span className="block font-normal">{sub}</span>}</span>
              <Icon.Next size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <Button size="field" variant="outline"><Icon.LogOut size={20} strokeWidth={2} aria-hidden="true" />Log out</Button>
    </PhoneFrame>
  );
}
