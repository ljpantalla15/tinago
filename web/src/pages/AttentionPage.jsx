import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/EmptyState.jsx';
import { showToast } from '@/components/Toast.jsx';
import { store, engine } from '@/sync/instance';
import { keepMine, keepServer, dismissRejected, acknowledge } from '@/sync/attention';

const FIELD_LABEL = { occupation: 'Occupation', civil_status_code: 'Civil status', education_code: 'Education', address_line: 'Address' };
const labelOf = (f) => FIELD_LABEL[f] || f.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const show = (v) => (v === null || v === undefined || v === '' ? 'Blank' : String(v));

const WHAT = { household: 'household', resident: 'resident' };

function Item({ item, onDone }) {
  const [busy, setBusy] = useState(false);
  const run = (fn, message) => async () => {
    setBusy(true);
    try { await fn(store, item); await engine.refresh(); onDone(message); } finally { setBusy(false); }
  };
  const subject = WHAT[item.entity] || 'record';

  if (item.kind === 'conflict') {
    return (
      <Card data-attention-item="conflict"><CardContent className="space-y-3 p-4">
        <p className="font-bold">Someone else changed this {subject} too</p>
        {(item.result.conflicts || []).map((c) => (
          <dl key={c.field} className="space-y-1" data-conflict-field={c.field}>
            <dt className="font-bold">{labelOf(c.field)}</dt>
            <dd>Mine: <span data-mine>{show(c.mine)}</span></dd>
            <dd>Server: <span data-server>{show(c.server)}</span></dd>
          </dl>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="field" onClick={run(keepMine, 'Kept mine')} disabled={busy}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Keep mine</Button>
          <Button size="field" variant="outline" onClick={run(keepServer, 'Kept server')} disabled={busy}><Icon.Synced size={20} strokeWidth={2} aria-hidden="true" />Keep server</Button>
        </div>
      </CardContent></Card>
    );
  }

  if (item.kind === 'possible_duplicate') {
    return (
      <Card data-attention-item="possible_duplicate"><CardContent className="space-y-3 p-4">
        <p className="font-bold">This resident may already be on the list</p>
        <ul className="space-y-1">
          {(item.result.possible_duplicates || []).map((d) => <li key={`${d.name}-${d.household_no}`}>{d.name}, household {d.household_no}</li>)}
        </ul>
        <Button size="field" variant="outline" onClick={run(acknowledge, 'Checked')} disabled={busy}><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />Mark as checked</Button>
      </CardContent></Card>
    );
  }

  const existing = item.result.existing;
  return (
    <Card data-attention-item="rejected"><CardContent className="space-y-3 p-4">
      <p className="font-bold">The server did not accept this {subject}</p>
      <p>{item.result.message || 'The change was refused.'}</p>
      {existing && <p>Already saved: {existing.name}{existing.household_no ? `, household ${existing.household_no}` : ''}</p>}
      <div className="flex flex-wrap gap-2">
        {existing?.household_uuid && <Button size="field" variant="outline" asChild><Link to={`/households/${existing.household_uuid}`}><Icon.Next size={20} strokeWidth={2} aria-hidden="true" />Open existing</Link></Button>}
        <Button size="field" variant="outline" onClick={run(dismissRejected, 'Removed')} disabled={busy}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />{item.action === 'create' ? 'Remove from phone' : 'Clear'}</Button>
      </div>
    </CardContent></Card>
  );
}

/** Needs attention: conflicts, rejected changes, and duplicate flags that wait for a person (BUILD_PLAN.md 7.7). */
export function AttentionPage() {
  const [items, setItems] = useState(null);
  const load = useCallback(async () => { setItems(store.unlocked ? await store.listAttention() : []); }, []);
  useEffect(() => { load(); }, [load]);

  const done = async (message) => { showToast({ type: 'success', message }); await load(); };

  return (
    <div className="page-stack mx-auto max-w-xl" data-attention-page>
      <h2 className="text-lg font-bold">Needs attention</h2>
      {items === null ? null : items.length === 0
        ? <EmptyState title="Nothing needs your check" description="Every change on this phone was accepted." />
        : items.map((it) => <Item key={it.id} item={it} onDone={done} />)}
    </div>
  );
}
