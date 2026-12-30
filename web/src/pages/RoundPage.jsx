import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { engine, store, useSyncState } from '@/sync/instance';
import { householdSummaries, filterSummaries } from '@/sync/localData';
import { RoundProgress } from '@/components/RoundProgress';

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
      const [households, residents] = await Promise.all([store.listHouseholds(), store.listResidents()]);
      const visits = await store.listVisits(round.uuid);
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
      <div className="page-stack mx-auto w-full max-w-3xl" data-round-page="none">
        <div className="group-box space-y-4 p-5">
          <p>No round is open for your zone. Sync when you are online, or ask an Admin to open a round.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={() => engine.run()} disabled={sync.phase === 'syncing'}>
              <Icon.Sync size={20} strokeWidth={2} aria-hidden="true" />Sync now
            </Button>
            <Button variant="outline" asChild><Link to="/households">Open households</Link></Button>
          </div>
        </div>
      </div>
    );
  }

  const { round } = state;
  const done = state.rows.filter((r) => r.group === 'done').length;
  return (
    <div className="page-stack" data-round-page="open">
      <div className="group-box p-4"><RoundProgress round={round} done={done} total={state.rows.length} /></div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="search-field lg:w-80">
          <Icon.Search size={20} strokeWidth={2} aria-hidden="true" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Household number or name" aria-label="Search households" />
        </div>
        <div className="flex items-center gap-3" role="group" aria-label="Sort by">
          <span className="text-sm text-muted-foreground">Sort by</span>
          <span className="seg-control">
            {[['address', 'Address'], ['purok', 'Zone']].map(([k, label]) => (
              <button key={k} type="button" className={`seg-btn ${sort === k ? 'on' : ''}`} aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
            ))}
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:ml-auto" data-print-links>
          {round.zone_ids.filter((z) => (user.zone_ids || []).includes(z)).map((z) => (
            <Button key={z} variant="outline" asChild><Link to={`/print/round/${round.uuid}/zone/${z}`}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print forms for zone {z}</Link></Button>
          ))}
        </div>
      </div>
      {/* A board: one column per status from tablets up, stacked on phones */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 md:grid-cols-3">
        {GROUPS.map(([key, title]) => {
          const list = shown.filter((r) => r.group === key);
          return (
            <section key={key} aria-labelledby={`g-${key}`} data-round-group={key} className="rounded-lg bg-[var(--page)] p-2 md:min-h-64">
              <h2 id={`g-${key}`} className="flex items-center gap-2 px-2 py-2 text-sm font-bold text-muted-foreground">{title} <span className="rounded bg-muted px-1.5 tabular-nums text-foreground" data-count>{list.length}</span></h2>
              {list.length === 0 ? <p className="px-2 pb-2 text-sm text-muted-foreground">No households here.</p> : (
                <ul className="space-y-2">
                  {list.map((r) => (
                    <li key={r.uuid} data-round-household={r.uuid}>
                      <Link to={`/round/${r.uuid}`} className="flex min-h-12 items-center gap-2 rounded-md bg-card p-3 shadow-raised transition-colors hover:bg-muted">
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold">{r.head_name ?? 'No head yet'}</span>
                          <span className="block text-sm tabular-nums text-muted-foreground">{r.household_no}</span>
                          <span className="block text-sm text-muted-foreground">{r.zone_name}{r.address_line ? `, ${r.address_line}` : ''}</span>
                          {r.visit && <span className="block text-sm">Last try {r.visit.date_of_visit}{r.visit.attempts > 1 ? `, ${r.visit.attempts} tries` : ''}</span>}
                        </span>
                        <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
