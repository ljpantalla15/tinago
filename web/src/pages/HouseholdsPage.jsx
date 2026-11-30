import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { ZONES } from '../constants.js';
import { Icon } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ChipGroup } from '@/components/ChipGroup';
import { HouseholdCard } from '@/components/HouseholdCard';
import { store } from '@/sync/instance';
import { useSyncState } from '@/sync/instance';
import { householdSummaries, filterSummaries } from '@/sync/localData';

const PAGE_SIZE = 20;

/** Households: search and browse every household in the worker's puroks (BUILD_PLAN.md 5.3, 5.5). */
export function HouseholdsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isBHW = user?.role === 'BHW';
  const zones = ZONES.filter((z) => !isBHW || (user.zone_ids || []).includes(z.id));
  const [q, setQ] = useState('');
  const [zone, setZone] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const sync = useSyncState();

  // Search waits 250 ms after the last keystroke. A new search starts at page 1.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      if (isBHW) {
        // A BHW works from the phone's own copy, so this screen works with no signal.
        try {
          const [hh, rs] = await Promise.all([store.listHouseholds(), store.listResidents()]);
          if (cancelled) return;
          const all = filterSummaries(householdSummaries(hh, rs), { q, zoneId: zone });
          setItems(all.slice(0, page * PAGE_SIZE));
          setTotal(all.length);
        } catch (err) {
          if (!cancelled) setError(err.message || 'Could not open the phone database.');
        } finally { if (!cancelled) setLoading(false); }
        return;
      }
      try {
        const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
        if (q.trim()) params.set('q', q.trim());
        if (zone) params.set('zone_id', zone);
        const res = await api(`/api/households?${params}`);
        if (cancelled) return;
        setItems((prev) => (page === 1 ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load households. Check your connection and try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, q ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [q, zone, page, isBHW, sync.pending, sync.lastSyncAt]);

  const onSearch = (value) => { setQ(value); setPage(1); };
  const onZone = (code) => { setZone(code); setPage(1); };
  const filtered = Boolean(q.trim() || zone);

  return (
    <div className="page-stack mx-auto w-full max-w-3xl">
      <div className="relative">
        <Icon.Search size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <Input type="search" aria-label="Search households" placeholder="Search by name or household number" value={q} onChange={(e) => onSearch(e.target.value)} className="pl-10" autoComplete="off" />
      </div>

      {zones.length > 1 && (
        <ChipGroup
          name="zone" label="Purok" allowClear columns={4} filter={false}
          items={zones.map((z) => ({ code: String(z.id), label: z.name, paper_label: z.name, print_code: `P${z.id}` }))}
          face={(it) => it.print_code}
          value={zone}
          onChange={onZone}
        />
      )}

      {isBHW && (
        <Button size="field" onClick={() => navigate('/households/new')}>
          <Icon.AddHousehold size={20} strokeWidth={2} aria-hidden="true" />Add household
        </Button>
      )}

      {error && (
        <Alert variant="destructive" role="alert">
          <Icon.Error size={20} strokeWidth={2} aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <p aria-live="polite" className="font-bold" data-household-count>
        {loading && items.length === 0 ? 'Loading households' : `${total} ${total === 1 ? 'household' : 'households'}`}
      </p>

      <div className="space-y-3">
        {loading && items.length === 0 && [0, 1, 2].map((i) => <Skeleton key={i} className="h-32 w-full" />)}
        {items.map((h) => <HouseholdCard key={h.id} household={h} sync={h.sync_state ?? 'synced'} />)}
      </div>

      {!loading && !error && items.length === 0 && (
        <p data-empty>
          {filtered
            ? 'No households match. Clear the search or pick another purok.'
            : isBHW ? 'No households yet in your puroks. Tap Add household to encode the first one.' : 'No households yet.'}
        </p>
      )}

      {items.length < total && (
        <Button variant="outline" size="field" disabled={loading} onClick={() => setPage((p) => p + 1)}>Show more households</Button>
      )}

      <p><Link to="/residents" className="min-h-12 font-bold text-primary underline underline-offset-2">Resident list and archive</Link></p>
    </div>
  );
}
