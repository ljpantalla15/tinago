import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '@/lib/icons';
import { useOnline } from '@/lib/useOnline';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { ChipGroup } from '@/components/ChipGroup.jsx';
import { showToast } from '@/components/Toast.jsx';
import { store, engine } from '@/sync/instance';

const KINDS = [
  { code: 'ACCESS', label: 'See my data', paper_label: 'See my data', print_code: 'See' },
  { code: 'CORRECT', label: 'Correct my data', paper_label: 'Correct my data', print_code: 'Correct' },
  { code: 'REMOVE', label: 'Remove my data', paper_label: 'Remove my data', print_code: 'Remove' },
];
const KIND_TEXT = { ACCESS: 'Wants to see their data', CORRECT: 'Wants a correction', REMOVE: 'Asked to be removed' };

/** Requests log (BUILD_PLAN.md 13.5): residents asking to see, correct, or remove their data. Needs a connection. */
export function RequestsPage() {
  const online = useOnline();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [people, setPeople] = useState([]);
  const [resident, setResident] = useState(null);
  const [kind, setKind] = useState('');
  const [name, setName] = useState('');
  const [details, setDetails] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(null); // request being marked done
  const [outcome, setOutcome] = useState('');

  const load = useCallback(async () => {
    try { setItems((await api('/api/requests')).items); setError(''); } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { if (online) load(); }, [online, load]);
  useEffect(() => {
    (async () => { if (store.unlocked) setPeople((await store.listResidents()).filter((r) => r.is_active !== false)); })();
  }, []);

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return people.filter((p) => `${p.last_name} ${p.first_name}`.toLowerCase().includes(needle) || `${p.first_name} ${p.last_name}`.toLowerCase().includes(needle)).slice(0, 8);
  }, [people, q]);

  const submit = async () => {
    setBusy(true);
    try {
      const made = await api('/api/requests', { method: 'POST', body: JSON.stringify({ resident_uuid: resident.uuid, kind, requester_name: name, details: details || null }) });
      showToast({ type: 'success', message: kind === 'REMOVE' ? 'Logged the request and deactivated the resident' : 'Logged the request' });
      setResident(null); setKind(''); setName(''); setDetails(''); setQ('');
      await load();
      if (kind === 'REMOVE') { await engine.run(); setPeople((await store.listResidents()).filter((r) => r.is_active !== false)); }
      return made;
    } catch (err) { setError(err.message); } finally { setBusy(false); setConfirm(false); }
    return null;
  };
  const start = () => {
    setError('');
    if (!resident || !kind || !name.trim()) { setError('Choose the resident, what they ask for, and write who is asking.'); return; }
    if (kind === 'REMOVE') setConfirm(true); else submit();
  };
  const finish = async () => {
    try {
      await api(`/api/requests/${closing.uuid}`, { method: 'PATCH', body: JSON.stringify({ outcome }) });
      showToast({ type: 'success', message: 'Marked the request done' });
      setClosing(null); setOutcome('');
      await load();
    } catch (err) { setError(err.message); }
  };

  return (
    <div className="page-stack mx-auto w-full max-w-3xl" data-requests-page>
      {!online && <Alert role="status"><Icon.Offline size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>Requests need a connection. Connect to the internet to log or read them.</AlertDescription></Alert>}
      {error && <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}

      <section className="space-y-3" aria-labelledby="new-h">
        <h2 id="new-h" className="text-xl font-bold">Log a request</h2>
        <div className="space-y-2">
          <Label htmlFor="rq-find" className="text-base font-bold">Find the resident</Label>
          <Input id="rq-find" type="search" value={q} onChange={(e) => { setQ(e.target.value); setResident(null); }} placeholder="Type at least 2 letters of the name" autoComplete="off" />
          {resident && <p className="font-bold" data-picked>{resident.last_name}, {resident.first_name}</p>}
          {!resident && matches.map((p) => (
            <Button key={p.uuid} variant="outline" className="w-full justify-start" onClick={() => { setResident(p); setQ(`${p.last_name}, ${p.first_name}`); }}>{p.last_name}, {p.first_name} &middot; born {p.birth_date}</Button>
          ))}
        </div>
        <ChipGroup label="What do they ask for" name="kind" items={KINDS} face={(it) => it.label} showSub={false} columns={1} value={kind} onChange={setKind} required />
        <div className="space-y-2"><Label htmlFor="rq-name" className="text-base font-bold">Who is asking</Label><Input id="rq-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="rq-details" className="text-base font-bold">Details (optional)</Label><Input id="rq-details" value={details} onChange={(e) => setDetails(e.target.value)} /></div>
        <Button size="field" disabled={!online || busy} onClick={start}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Log request</Button>
      </section>

      <section className="space-y-2" aria-labelledby="list-h">
        <h2 id="list-h" className="text-xl font-bold">Requests</h2>
        {items?.length === 0 && <p>No requests have been logged.</p>}
        {items?.map((r) => (
          <Card key={r.uuid} data-request={r.uuid} data-status={r.status}><CardContent className="space-y-1 p-4">
            <p className="font-bold">{r.resident.last_name}, {r.resident.first_name} &middot; {KIND_TEXT[r.kind]}</p>
            <p>Asked by {r.requester_name} on {r.received_on}. {r.status === 'OPEN' ? 'Open.' : 'Done.'}</p>
            {r.details && <p>{r.details}</p>}
            {r.outcome && <p>What was done: {r.outcome}</p>}
            {r.status === 'OPEN' && <Button variant="outline" onClick={() => { setClosing(r); setOutcome(''); }}><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />Mark done</Button>}
          </CardContent></Card>
        ))}
      </section>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent data-confirm-removal>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {resident?.first_name} from the active list?</AlertDialogTitle>
            <AlertDialogDescription>The resident is set to inactive with the reason "Data subject request". The record is kept, as the rules require, and the request is logged.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={submit}>Remove from active list</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(closing)} onOpenChange={(o) => !o && setClosing(null)}>
        <AlertDialogContent data-finish-dialog>
          <AlertDialogHeader><AlertDialogTitle>Mark the request done</AlertDialogTitle><AlertDialogDescription>Write what was done for the resident.</AlertDialogDescription></AlertDialogHeader>
          <div className="space-y-2"><Label htmlFor="rq-outcome" className="text-base font-bold">What was done</Label><Input id="rq-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} /></div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!outcome.trim()} onClick={finish}>Mark done</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
