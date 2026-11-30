import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { ChipGroup } from '@/components/ChipGroup.jsx';
import { showToast } from '@/components/Toast.jsx';
import { ZONES } from '../constants.js';

const TYPES = [
  { code: 'QUARTERLY', label: 'Quarterly', paper_label: 'Quarterly', print_code: 'Q' },
  { code: 'ANNUAL', label: 'Annual', paper_label: 'Annual', print_code: 'A' },
];
const PROGRESS_COLS = [['households', 'Households'], ['to_visit', 'To visit'], ['visited', 'Visited'], ['not_home', 'Not home'], ['refused', 'Refused'], ['moved_away', 'Moved away'], ['house_vacant', 'Vacant'], ['percent_done', 'Done %']];
const CHANGE_COLS = [['new_members', 'New members'], ['deaths', 'Deaths'], ['moved_out', 'Moved out'], ['new_pregnancies', 'New pregnancies'], ['new_pwd', 'New PWD'], ['new_seniors', 'New seniors']];

function Table({ label, cols, rows, total, name }) {
  return (
    <div className="overflow-x-auto" data-table={name}>
      <table className="w-full text-left tabular-nums">
        <caption className="sr-only">{label}</caption>
        <thead><tr><th className="p-2">Purok</th>{cols.map(([k, t]) => <th key={k} className="p-2">{t}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.zone_id} className="border-t border-border" data-purok={r.zone_id}><th className="p-2 font-normal">{r.zone_name}</th>{cols.map(([k]) => <td key={k} className="p-2" data-col={k}>{r[k]}</td>)}</tr>)}
          {total && <tr className="border-t-2 border-border font-bold" data-total><th className="p-2">Total</th>{cols.map(([k]) => <td key={k} className="p-2" data-col={k}>{total[k]}</td>)}</tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Admin: open and close rounds, follow progress, read the changes summary, compare rounds (BUILD_PLAN.md 8.1, 8.7, 8.8). */
export function RoundsPage() {
  const [rounds, setRounds] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [compareId, setCompareId] = useState('');
  const [compare, setCompare] = useState(null);
  const [form, setForm] = useState({ name: '', round_type: 'QUARTERLY', starts_on: '', ends_on: '', zone_ids: [] });
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    try { setRounds((await api('/api/rounds')).items); } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!selected) { setDetail(null); return undefined; }
    let cancelled = false;
    Promise.all([api(`/api/rounds/${selected}/progress`), api(`/api/rounds/${selected}/changes`)])
      .then(([progress, changes]) => { if (!cancelled) setDetail({ progress, changes }); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [selected]);

  useEffect(() => {
    if (!selected || !compareId) { setCompare(null); return; }
    api(`/api/rounds/compare?a=${selected}&b=${compareId}`).then(setCompare).catch((err) => setError(err.message));
  }, [selected, compareId]);

  const open = async () => {
    setFormError('');
    if (!form.name.trim() || !form.starts_on || !form.ends_on || form.zone_ids.length === 0) { setFormError('Fill in the name, both dates, and at least one purok.'); return; }
    try {
      const made = await api('/api/rounds', { method: 'POST', body: JSON.stringify({ ...form, name: form.name.trim() }) });
      showToast({ type: 'success', message: `Opened round ${made.name}` });
      setForm({ name: '', round_type: 'QUARTERLY', starts_on: '', ends_on: '', zone_ids: [] });
      await load();
      setSelected(made.id);
    } catch (err) { setFormError(err.message); }
  };

  const close = async (id) => {
    try {
      await api(`/api/rounds/${id}/close`, { method: 'POST' });
      showToast({ type: 'success', message: 'Closed the round' });
      await load();
      setSelected(null);
      setTimeout(() => setSelected(id), 0);
    } catch (err) { showToast({ type: 'danger', message: err.message }); }
  };

  const toggleZone = (id) => setForm((f) => ({ ...f, zone_ids: f.zone_ids.includes(id) ? f.zone_ids.filter((z) => z !== id) : [...f.zone_ids, id] }));
  const chosen = rounds?.find((r) => r.id === selected);

  return (
    <div className="page-stack mx-auto w-full max-w-4xl" data-rounds-page>
      {error && <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}

      <section className="no-print space-y-3" aria-labelledby="open-h">
        <h2 id="open-h" className="text-xl font-bold">Open a round</h2>
        {formError && <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{formError}</AlertDescription></Alert>}
        <div className="space-y-2"><Label htmlFor="rd-name" className="text-base font-bold">Name</Label><Input id="rd-name" placeholder="2027 Q1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <ChipGroup label="Type" name="round_type" items={TYPES} face={(it) => it.label} showSub={false} columns={2} value={form.round_type} onChange={(v) => setForm({ ...form, round_type: v })} required />
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label htmlFor="rd-start" className="text-base font-bold">Start date</Label><Input id="rd-start" type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="rd-end" className="text-base font-bold">End date</Label><Input id="rd-end" type="date" value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} /></div>
        </div>
        <fieldset className="space-y-1">
          <legend className="font-bold">Puroks covered</legend>
          {ZONES.map((z) => (
            <label key={z.id} className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-6 w-6" checked={form.zone_ids.includes(z.id)} onChange={() => toggleZone(z.id)} />{z.name}</label>
          ))}
        </fieldset>
        <Button size="field" onClick={open}><Icon.AddHousehold size={20} strokeWidth={2} aria-hidden="true" />Open round</Button>
      </section>

      <section className="no-print space-y-2" aria-labelledby="list-h">
        <h2 id="list-h" className="text-xl font-bold">Rounds</h2>
        {rounds?.length === 0 && <p>No round has been opened yet.</p>}
        {rounds?.map((r) => (
          <Card key={r.id} data-round={r.id}><CardContent className="p-0">
            <button type="button" className="flex min-h-14 w-full items-center gap-3 p-4 text-left" aria-pressed={selected === r.id} onClick={() => { setSelected(r.id); setCompareId(''); }}>
              <span className="flex-1"><span className="block font-bold">{r.name}</span><span className="block">{r.starts_on} to {r.ends_on} &middot; Purok {r.zone_ids.join(', ')}</span></span>
              <span className="font-bold" data-status>{r.status === 'OPEN' ? 'Open' : 'Closed'}</span>
            </button>
          </CardContent></Card>
        ))}
      </section>

      {chosen && detail && (
        <section className="space-y-4" aria-labelledby="detail-h" data-round-detail>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="detail-h" className="text-xl font-bold">{chosen.name}</h2>
            <div className="no-print flex gap-2">
              <Button variant="outline" onClick={() => window.print()}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print summary</Button>
              {chosen.status === 'OPEN' && <Button variant="outline" onClick={() => close(chosen.id)}><Icon.Archive size={20} strokeWidth={2} aria-hidden="true" />Close round</Button>}
            </div>
          </div>
          <h3 className="text-lg font-bold">Progress</h3>
          <Table name="progress" label="Progress by purok" cols={PROGRESS_COLS} rows={detail.progress.puroks} total={detail.progress.total} />
          <h3 className="text-lg font-bold">What changed</h3>
          <Table name="changes" label="Changes by purok" cols={CHANGE_COLS} rows={detail.changes.puroks} total={detail.changes.total} />

          <div className="no-print space-y-2">
            <ChipGroup label="Compare with another round" name="compare" allowClear filter={false} columns={2}
              items={(rounds || []).filter((r) => r.id !== chosen.id).map((r) => ({ code: String(r.id), label: r.name, paper_label: r.name, print_code: r.name }))}
              face={(it) => it.label} showSub={false} value={compareId} onChange={setCompareId} />
          </div>
          {compare && (
            <div className="overflow-x-auto" data-table="compare">
              <h3 className="text-lg font-bold">{compare.a.name} against {compare.b.name}</h3>
              <table className="w-full text-left tabular-nums">
                <thead><tr><th className="p-2">Purok</th>{compare.groups.map((g) => <th key={g} className="p-2">{g}</th>)}</tr></thead>
                <tbody>
                  {[...new Set(compare.items.map((i) => i.zone_id))].map((z) => (
                    <tr key={z} className="border-t border-border" data-purok={z}>
                      <th className="p-2 font-normal">{compare.items.find((i) => i.zone_id === z).zone_name}</th>
                      {compare.groups.map((g) => { const i = compare.items.find((x) => x.zone_id === z && x.age_risk_group === g); return <td key={g} className="p-2" data-group={g}>{i.a} to {i.b} ({i.change > 0 ? '+' : ''}{i.change})</td>; })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
