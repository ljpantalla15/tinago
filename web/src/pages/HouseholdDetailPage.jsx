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
          if (!cancelled) setHousehold({ ...h, zone_name: ZONES.find((z) => z.id === h.zone_id)?.name ?? `Purok ${h.zone_id}`, members });
        } catch (err) { if (!cancelled) setError(err.message || 'Could not open the phone database.'); }
      })();
      return () => { cancelled = true; };
    }
    api(`/api/households/${id}`)
      .then((h) => { if (!cancelled) setHousehold(h); })
      .catch((err) => { if (!cancelled) setError(err.status === 404 ? 'This household was not found, or it is outside your puroks.' : (err.message || 'Could not load this household.')); });
    return () => { cancelled = true; };
  }, [id, sync.pending, sync.lastSyncAt]);

  const asOf = localISODate();
  return (
    <div className="page-stack mx-auto w-full max-w-3xl">
      <Link to="/households" className="inline-flex min-h-12 items-center gap-1 font-bold text-primary">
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
        <>
          <Card>
            <CardContent className="space-y-2 p-4" data-household-header>
              <p className="text-lg font-bold tabular-nums">{household.household_no}</p>
              <p>{household.zone_name}{household.address_line ? `, ${household.address_line}` : ''}</p>
              <p>Last visit <span className="tabular-nums">{household.date_of_visit}</span> &middot; {household.members.length} {household.members.length === 1 ? 'member' : 'members'}</p>
              <p>
                Water {printCode(WATER_SOURCES, household.water_source_code) || 'not stated'}
                {' '}&middot; Toilet {printCode(TOILET_FACILITIES, household.toilet_facility_code) || 'not stated'}
                {household.is_4ps_household ? ' · 4Ps' : ''}
              </p>
              <SyncChip state={household.sync_state ?? 'synced'} />
              {isUuid(id) && <Button variant="outline" asChild><Link to={`/print/household/${id}`}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print form</Link></Button>}
            </CardContent>
          </Card>
          <h2 className="text-xl font-bold">Members</h2>
          <div className="space-y-3">
            {household.members.map((m) => <MemberCard key={m.id ?? m.uuid} member={m} asOf={asOf} />)}
          </div>
        </>
      )}
    </div>
  );
}
