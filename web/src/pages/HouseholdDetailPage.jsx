import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { WATER_SOURCES, TOILET_FACILITIES, printCode } from '@bhc/shared';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SyncChip } from '@/components/SyncChip';
import { MemberCard } from '@/components/MemberCard';
import { Avatar } from '@/components/Avatar';
import { localISODate } from '../lib/utils.js';
import { store, useSyncState } from '@/sync/instance';
import { residentView } from '@/sync/localData';
import { ZONES } from '../constants.js';

const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** One household with its member cards (BUILD_PLAN.md 5.5). Read only for now. */
export function HouseholdDetailPage() {
  const { id } = useParams();
  const [household, setHousehold] = useState(null);
  const [error, setError] = useState('');
  const sync = useSyncState();

  useEffect(() => {
    let cancelled = false;
    setHousehold(null);
    setError('');
    if (isUuid(id)) {
      // A BHW's households live on the phone and are found by uuid.
      (async () => {
        try {
          const h = await store.getHousehold(id);
          if (!h) { if (!cancelled) setError('This household was not found on this phone.'); return; }
          const asOf = localISODate();
          const members = (await store.residentsOf(id)).filter((r) => r.is_active !== false).map((r) => residentView(r, h, asOf));
          const order = { HEAD: 1, SPOUSE: 2, SON: 3, DAUGHTER: 4 };
          members.sort((a, b) => (order[a.relation_to_head] ?? 5) - (order[b.relation_to_head] ?? 5) || String(a.birth_date).localeCompare(String(b.birth_date)));
          if (!cancelled) setHousehold({ ...h, zone_name: ZONES.find((z) => z.id === h.zone_id)?.name ?? `Zone ${h.zone_id}`, members });
        } catch (err) { if (!cancelled) setError(err.message || 'Could not open the phone database.'); }
      })();
      return () => { cancelled = true; };
    }
    api(`/api/households/${id}`)
      .then((h) => { if (!cancelled) setHousehold(h); })
      .catch((err) => { if (!cancelled) setError(err.status === 404 ? 'This household was not found, or it is outside your zones.' : (err.message || 'Could not load this household.')); });
    return () => { cancelled = true; };
  }, [id, sync.pending, sync.lastSyncAt]);

  const asOf = localISODate();
  return (
    <div className="page-stack w-full">
      <Link to="/households" className="-mt-4 inline-flex self-start min-h-12 items-center gap-1 font-bold text-primary">
        <Icon.Back size={20} strokeWidth={2} aria-hidden="true" />Households
      </Link>

      {error && (
        <Alert variant="destructive" role="alert">
          <Icon.Error size={20} strokeWidth={2} aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!household && !error && <Skeleton className="h-40 w-full" />}

      {household && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-3 lg:sticky lg:top-24" data-household-header>
            <div className="flex flex-col items-center gap-2 text-center">
              <Avatar name={household.members[0] ? `${household.members[0].last_name}, ${household.members[0].first_name}` : ''} className="h-20 w-20 bg-card text-2xl" />
              <p className="text-xl font-bold tabular-nums">{household.household_no}</p>
              <p className="text-sm text-muted-foreground">{household.zone_name}{household.address_line ? `, ${household.address_line}` : ''}</p>
              <SyncChip state={household.sync_state ?? 'synced'} />
            </div>
            <Card>
              <CardContent className="space-y-3 p-5">
                <h2 className="text-lg font-bold">Household information</h2>
                <dl className="grid grid-cols-2 gap-3">
                  {[
                    ['Last visit', household.date_of_visit],
                    ['Members', household.members.length],
                    ['Water', printCode(WATER_SOURCES, household.water_source_code) || 'Not stated'],
                    ['Toilet', printCode(TOILET_FACILITIES, household.toilet_facility_code) || 'Not stated'],
                    ...(household.is_4ps_household ? [['4Ps', 'Yes']] : []),
                  ].map(([term, value]) => (
                    <div key={term}>
                      <dt className="text-sm text-muted-foreground">{term}</dt>
                      <dd className="font-bold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
            {isUuid(id) && <Button variant="outline" size="field" className="sm:w-full" asChild><Link to={`/print/household/${id}`}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print form</Link></Button>}
          </div>
          <section className="space-y-3">
            <h2 className="group-title">Members</h2>
            {household.members.map((m) => <MemberCard key={m.id ?? m.uuid} member={m} asOf={asOf} />)}
          </section>
        </div>
      )}
    </div>
  );
}
