import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { SkeletonNum } from '../components/Skeleton.jsx';
import { ZONES, MASTERLIST_CATEGORIES } from '../constants.js';
import { Icon } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ProgrammeTile } from '@/components/ProgrammeTile';
import { RoundProgress } from '@/components/RoundProgress';
import { engine, store, useSyncState } from '@/sync/instance';
import { masterlistCounts } from '@/sync/localData';
import { localISODate } from '../lib/utils.js';
import { groupOf } from './RoundPage.jsx';

const DRAFT_KEY = 'bhc_household_draft_v1';
const hasDraft = () => {
  try { return Boolean(sessionStorage.getItem(DRAFT_KEY)); } catch { return false; }
};

/** Home for health workers: find a resident, see the program counts, then the round and the zones. Reads the phone's own copy. */
export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const sync = useSyncState();
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const draft = hasDraft();
  const zones = useMemo(() => ZONES.filter((z) => (user.zone_ids || []).includes(z.id)), [user.zone_ids]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!store.unlocked) return;
      const [hh, rs, round] = await Promise.all([store.listHouseholds(), store.listResidents(), store.openRoundFor(user.zone_ids || [])]);
      const households = hh.filter((h) => h.is_active !== false);
      const zoneOf = new Map(households.map((h) => [h.uuid, h.zone_id]));
      const byZone = {};
      for (const h of households) { byZone[h.zone_id] ??= { households: 0, residents: 0 }; byZone[h.zone_id].households += 1; }
      for (const r of rs) { const z = byZone[zoneOf.get(r.household_uuid)]; if (z && r.is_active !== false) z.residents += 1; }
      let progress = null;
      if (round) {
        const visits = new Map((await store.listVisits(round.uuid)).map((v) => [v.household_uuid, v]));
        const due = hh.filter((h) => round.zone_ids.includes(h.zone_id));
        progress = { round, total: due.length, done: due.filter((h) => groupOf(visits.get(h.uuid)) === 'done').length };
      }
      if (!cancelled) setData({ counts: masterlistCounts(rs, hh, { asOf: localISODate() }), byZone, progress, empty: hh.length === 0 });
    })().catch((err) => { if (!cancelled) setError(err.message || 'Could not open the phone database.'); });
    return () => { cancelled = true; };
  }, [user.zone_ids, sync.pending, sync.lastSyncAt]);

  // Before the first sync there is nothing to count yet, so show placeholders and not zeros.
  const waiting = !data || (data.empty && !sync.lastSyncAt);
  const n = (v) => (waiting ? <SkeletonNum /> : v ?? 0);
  const today = new Date().toLocaleDateString('en-PH', { weekday: 'long', day: 'numeric', month: 'long' });

  const onSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/residents?q=${encodeURIComponent(q)}` : '/residents');
  };

  return (
    <div className="page-stack" data-home-page>
      <p className="-mt-3 text-sm text-muted-foreground">{today}. Marhay na aldaw, {(user.full_name || '').split(' ')[0]}.</p>

      <form onSubmit={onSearch} role="search" className="flex gap-2">
        <div className="search-field flex-1">
          <Icon.Search size={20} strokeWidth={2} aria-hidden="true" />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a resident" aria-label="Find a resident by name" />
        </div>
        <Button type="submit" size="lg">Search</Button>
      </form>

      {error && <p role="alert" className="font-bold text-destructive">{error}</p>}
      {sync.pending > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-accent p-4 text-accent-foreground">
          <p className="font-bold">{sync.pending} waiting to send</p>
          <Button onClick={() => engine.run()} disabled={sync.phase === 'syncing'}>Send now</Button>
        </div>
      )}

      <section aria-labelledby="home-lists">
        <h2 id="home-lists" className="group-title">Lists</h2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
          {MASTERLIST_CATEGORIES.map((c) => (
            <ProgrammeTile key={c.key} as={Link} to={`/masterlists?category=${c.key}`} list={c.key} count={n(data?.counts[c.key])} />
          ))}
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <section aria-labelledby="home-round">
          <h2 id="home-round" className="group-title">Visit round</h2>
          <div className="group-box p-4">
            {data?.progress ? (
              <>
                <RoundProgress {...data.progress} />
                <Button size="lg" className="mt-4 w-full sm:w-auto" asChild><Link to="/round" data-tour="/round" className="scroll-mb-40"><Icon.Round size={20} strokeWidth={2} aria-hidden="true" />Visit households</Link></Button>
              </>
            ) : (
              <>
                <p>No round is open for your zone. Sync when you are online, or ask an Admin to open a round.</p>
                <Button variant="outline" className="mt-4 w-full" onClick={() => engine.run()} disabled={sync.phase === 'syncing'}>
                  <Icon.Sync size={20} strokeWidth={2} aria-hidden="true" />Sync now
                </Button>
              </>
            )}
          </div>
          {draft && (
            <Link to="/households/new" className="list-row mt-3 !rounded-lg border border-border bg-card">
              <Icon.Edit size={20} strokeWidth={2} aria-hidden="true" className="text-primary" />
              <span className="list-row-body"><strong className="block">Continue household draft</strong><span className="text-sm text-muted-foreground">It is kept until you close this tab.</span></span>
              <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="text-muted-foreground" />
            </Link>
          )}
        </section>

        <section aria-labelledby="home-zones">
          <h2 id="home-zones" className="group-title">Your zones</h2>
          {zones.length === 0 && <p>No zone is assigned to your account yet. Ask the administrator to assign one.</p>}
          <div className="group-box">
            {zones.map((z) => (
              <Link key={z.id} to={`/residents?zone=${z.id}`} className="list-row">
                <span className="list-row-body">
                  <strong className="block">{z.name}</strong>
                  <span className="block text-sm text-muted-foreground">{n(data?.byZone[z.id]?.households)} households, {n(data?.byZone[z.id]?.residents)} residents</span>
                </span>
                <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="text-muted-foreground" />
              </Link>
            ))}
            <Link to="/residents" className="list-row font-bold text-primary"><span className="list-row-body">All residents</span><Icon.Next size={20} strokeWidth={2} aria-hidden="true" /></Link>
          </div>
        </section>
      </div>
    </div>
  );
}
