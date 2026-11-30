import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LocalGate } from '@/components/LocalGate.jsx';
import { PrintForm } from '../print/PrintForm.jsx';
import { formFor } from '../print/build.js';
import { localISODate } from '../lib/utils.js';
import { store } from '@/sync/instance';

function Shell({ back, note, children, error }) {
  return (
    <>
      <div className="no-print pf-toolbar">
        <Link to={back} className="inline-flex min-h-12 items-center gap-1 font-bold text-primary"><Icon.Back size={20} strokeWidth={2} aria-hidden="true" />Back</Link>
        <p>{note} Paper size 8.5 x 13 in, landscape, scale 100 percent.</p>
        <Button onClick={() => window.print()} disabled={Boolean(error) || !children}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print</Button>
      </div>
      {error && <div className="no-print p-4"><Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert></div>}
      {children}
    </>
  );
}

/** Loads forms from the phone's own copy, so printing works with no signal (BUILD_PLAN.md 9.8). */
function useForms(load, deps) {
  const [state, setState] = useState({ forms: null, error: '' });
  useEffect(() => {
    let cancelled = false;
    load().then((forms) => { if (!cancelled) setState({ forms, error: '' }); })
      .catch((err) => { if (!cancelled) setState({ forms: null, error: err.message || 'Could not open the phone database.' }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

const active = (list) => list.filter((r) => r.is_active !== false);

/** /print/household/:uuid: the household as it stands now. */
function HouseholdPrint() {
  const { uuid } = useParams();
  const { user } = useAuth();
  const { forms, error } = useForms(async () => {
    const household = await store.getHousehold(uuid);
    if (!household) throw new Error('This household was not found on this phone.');
    const members = active(await store.residentsOf(uuid));
    return [formFor({ household, members, dateOfVisit: household.date_of_visit, asOf: localISODate(), interviewedBy: user.full_name })];
  }, [uuid]);
  return <Shell back={`/households/${uuid}`} note="Filled from the latest data on this phone." error={error}>{forms?.map((f, i) => <PrintForm key={i} {...f} />)}</Shell>;
}

/** /print/visit/:uuid: the form as it stood on one visit, from the visit snapshot (BUILD_PLAN.md 8.9). */
function VisitPrint() {
  const { uuid } = useParams();
  const { user } = useAuth();
  const { forms, error } = useForms(async () => {
    const visit = await store.getVisitByUuid(uuid);
    if (!visit) throw new Error('This visit was not found on this phone.');
    if (!visit.snapshot) throw new Error('This visit has no saved form. Only visits with the outcome Visited keep one.');
    const { household, members } = visit.snapshot;
    return [{ ...formFor({ household, members, dateOfVisit: visit.date_of_visit, asOf: visit.date_of_visit, interviewedBy: String(visit.visited_by) === String(user.id) ? user.full_name : '' }), back: visit.household_uuid }];
  }, [uuid]);
  return <Shell back={forms ? `/households/${forms[0].back}` : '/households'} note="Printed as it stood on the day of the visit." error={error}>{forms?.map((f, i) => <PrintForm key={i} rows={f.rows} meta={f.meta} />)}</Shell>;
}

/** /print/round/:id/zone/:zone_id: one pre-filled form per household for paper fallback. The date of visit stays blank for the pen. */
function RoundZonePrint() {
  const { id, zone_id: zoneId } = useParams();
  const { user } = useAuth();
  const { forms, error } = useForms(async () => {
    const round = (await store.listRounds()).find((r) => String(r.id ?? r.uuid) === id || r.uuid === id);
    if (!round) throw new Error('This round was not found on this phone.');
    if (!round.zone_ids.includes(Number(zoneId)) || !(user.zone_ids || []).includes(Number(zoneId))) throw new Error('This purok is not part of the round, or not yours.');
    const households = active(await store.listHouseholds()).filter((h) => h.zone_id === Number(zoneId)).sort((a, b) => a.household_no.localeCompare(b.household_no));
    const out = [];
    for (const household of households) {
      const members = active(await store.residentsOf(household.uuid));
      if (members.length) out.push(formFor({ household, members, dateOfVisit: '', asOf: localISODate(), interviewedBy: user.full_name }));
    }
    if (!out.length) throw new Error('No households with members were found in this purok on this phone.');
    return out;
  }, [id, zoneId]);
  return <Shell back="/round" note={forms ? `${forms.length} ${forms.length === 1 ? 'form' : 'forms'}, one per household, with the date of visit left blank.` : 'Preparing forms.'} error={error}>{forms?.map((f, i) => <PrintForm key={i} {...f} />)}</Shell>;
}

const Gated = ({ children }) => { const { user } = useAuth(); return <LocalGate user={user}>{children}</LocalGate>; };
export const PrintHouseholdPage = () => <Gated><HouseholdPrint /></Gated>;
export const PrintVisitPage = () => <Gated><VisitPrint /></Gated>;
export const PrintRoundZonePage = () => <Gated><RoundZonePrint /></Gated>;
