import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { engine, store, useSyncState } from '@/sync/instance';
import { householdSummaries, filterSummaries } from '@/sync/localData';

const GROUPS = [['todo', 'To visit'], ['nothome', 'Not home'], ['done', 'Done']];

/** Which list a household belongs in, from its visit in this round (BUILD_PLAN.md 8.4 step 1). */
export const groupOf = (visit) => (!visit ? 'todo' : visit.outcome === 'NOT_HOME' ? 'nothome' : 'done');

/** The open round, with the BHW's households grouped To visit, Not home, and Done. */
export function RoundPage() {
  const { user } = useAuth();
  const sync = useSyncState();
  const [state, setState] = useState({ loading: true });
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('address');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!store.unlocked) return;
      const round = await store.openRoundFor(user.zone_ids || []);
      if (!round) { if (!cancelled) setState({ loading: false, round: null }); return; }
      const [households, residents, visits] = await Promise.all([store.listHouseholds(), store.listResidents(), store.listVisits(round.uuid)]);
      const byHousehold = new Map(visits.map((v) => [v.household_uuid, v]));
      const rows = householdSummaries(households.filter((h) => round.zone_ids.includes(h.zone_id)), residents)
        .map((s) => ({ ...s, visit: byHousehold.get(s.uuid), group: groupOf(byHousehold.get(s.uuid)) }));
      if (!cancelled) setState({ loading: false, round, rows });
    })().catch((err) => { if (!cancelled) setState({ loading: false, error: err.message }); });
    return () => { cancelled = true; };
  }, [user.zone_ids, sync.pending, sync.lastSyncAt]);

  const shown = useMemo(() => {
    const rows = filterSummaries(state.rows || [], { q });
    const key = sort === 'purok' ? (r) => `${r.zone_id}-${r.address_line ?? ''}` : (r) => `${r.address_line ?? '~'}-${r.household_no}`;
    return [...rows].sort((a, b) => key(a).localeCompare(key(b)));
  }, [state.rows, q, sort]);

  if (state.loading) return null;
  if (state.error) return <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (!state.round) {
    return (
      <div className="mx-auto w-full max-w-md" data-round-page="none">
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-6 text-center">
            <span aria-hidden="true" className="flex h-20 w-20 items-center justify-center rounded-full bg-accent text-accent-foreground"><Icon.Round size={36} strokeWidth={2} /></span>
            <Alert className="border-0 p-0 [&>svg]:hidden [&>svg~*]:pl-0"><Icon.Info size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription className="text-base">No round is open for your zone. Sync when you are online, or ask an Admin to open a round.</AlertDescription></Alert>
            <Button size="field" className="sm:w-full" onClick={() => engine.run()} disabled={sync.phase === 'syncing'}>
              <Icon.Sync size={20} strokeWidth={2} aria-hidden="true" />Sync now
            </Button>
            <Button size="field" className="sm:w-full" variant="outline" asChild>
              <Link to="/households"><Icon.Households size={20} strokeWidth={2} aria-hidden="true" />Open households</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { round } = state;
  return (
    <div className="page-stack mx-auto w-full max-w-3xl" data-round-page="open">
      <div>
        <h2 className="text-xl font-bold">{round.name}</h2>
        <p>{round.starts_on} to {round.ends_on}</p>
      </div>
      <div className="flex flex-wrap gap-2" data-print-links>
        {round.zone_ids.filter((z) => (user.zone_ids || []).includes(z)).map((z) => (
          <Button key={z} variant="outline" asChild><Link to={`/print/round/${round.uuid}/zone/${z}`}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print forms for zone {z}</Link></Button>
        ))}
      </div>
      <div className="relative">
        <Icon.Search size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Household number or head's name" aria-label="Search households" className="pl-10" />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sort by">
        <span className="font-bold">Sort by</span>
        {[['address', 'Address'], ['purok', 'Zone']].map(([k, label]) => (
          <Button key={k} variant={sort === k ? 'default' : 'outline'} aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</Button>
        ))}
      </div>
      {GROUPS.map(([key, title]) => {
        const list = shown.filter((r) => r.group === key);
        return (
          <section key={key} aria-labelledby={`g-${key}`} className="space-y-2" data-round-group={key}>
            <h3 id={`g-${key}`} className="text-lg font-bold">{title} <span className="tabular-nums" data-count>{list.length}</span></h3>
            {list.length === 0 && <p>None.</p>}
            {list.map((r) => (
              <Card key={r.uuid} data-round-household={r.uuid}>
                <CardContent className="p-0">
                  <Link to={`/round/${r.uuid}`} className="flex min-h-14 items-center gap-3 p-4">
                    <span className="flex-1">
                      <span className="block font-bold tabular-nums">{r.household_no}</span>
                      <span className="block">{r.head_name ?? 'No head yet'} &middot; {r.zone_name}{r.address_line ? `, ${r.address_line}` : ''}</span>
                      {r.visit && <span className="block">Last try {r.visit.date_of_visit}{r.visit.attempts > 1 ? `, ${r.visit.attempts} tries` : ''}</span>}
                    </span>
                    <Icon.Next size={20} strokeWidth={2} aria-hidden="true" />
                  </Link>
                </CardContent>
              </Card>
            ))}
          </section>
        );
      })}
    </div>
  );
}
