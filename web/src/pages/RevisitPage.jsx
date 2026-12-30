import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { VISIT_OUTCOMES, LEAVE_REASONS, revisitPrompts, WATER_SOURCES, TOILET_FACILITIES, printCode } from '@bhc/shared';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { ChipGroup } from '@/components/ChipGroup.jsx';
import { MemberCard } from '@/components/MemberCard';
import { MemberUpdateDialog, FIELD_LABEL } from '@/components/MemberUpdateDialog.jsx';
import { showToast } from '@/components/Toast.jsx';
import { localISODate } from '../lib/utils.js';
import { store, engine } from '@/sync/instance';
import { residentView, zoneName } from '@/sync/localData';
import { visitChange } from '@/sync/ops';

const NEW_MEMBER_RELATIONS = [
  { code: 'SPOUSE', label: 'Spouse', paper_label: 'Spouse', print_code: '2' },
  { code: 'SON', label: 'Son', paper_label: 'Son', print_code: '3' },
  { code: 'DAUGHTER', label: 'Daughter', paper_label: 'Daughter', print_code: '4' },
  { code: 'OTHER', label: 'Others (specify)', paper_label: 'Others', print_code: '5' },
];
const SEXES = [{ code: 'F', label: 'Female', paper_label: 'Female', print_code: 'F' }, { code: 'M', label: 'Male', paper_label: 'Male', print_code: 'M' }];

/**
 * Revisit a household (BUILD_PLAN.md 8.4, 5.5): pick the outcome. "Visited" opens a review where each member is
 * No change, Update, or Left household. The visit and its changes save to the phone as one group.
 */
export function RevisitPage() {
  const { uuid } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const [notice, setNotice] = useState(false);
  const [actions, setActions] = useState({});           // member uuid -> { type: 'none' | 'update' | 'left', patch, reason }
  const [hhPatch, setHhPatch] = useState(null);
  const [added, setAdded] = useState([]);
  const [dialog, setDialog] = useState(null);           // { kind: 'update' | 'left' | 'household' | 'add', member }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const household = await store.getHousehold(uuid);
      const round = await store.openRoundFor(user.zone_ids || []);
      if (!household) { setError('This household was not found on this phone.'); return; }
      if (!round || !round.zone_ids.includes(household.zone_id)) { setError('No round is open for this zone.'); return; }
      const asOf = localISODate();
      const members = (await store.residentsOf(uuid)).filter((r) => r.is_active !== false);
      const visit = await store.getVisit(round.uuid, uuid);
      if (!cancelled) setData({ household, round, visit, members, views: members.map((m) => residentView(m, household, asOf)), asOf });
    })().catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [uuid, user.zone_ids]);

  if (error) return <div className="page-stack w-full"><Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert></div>;
  if (!data) return null;
  const { household, round, visit, members, views, asOf } = data;
  const act = (id) => actions[id] ?? { type: 'none' };
  const setAct = (id, a) => setActions((s) => ({ ...s, [id]: a }));
  // A prompt answer is one more changed field on the member, so it joins the same update (BUILD_PLAN.md 8.5).
  const addPatch = (id, patch) => setActions((s) => ({ ...s, [id]: { type: 'update', patch: { ...(s[id]?.type === 'update' ? s[id].patch : {}), ...patch } } }));
  const visitDate = localISODate();
  const head = members.find((m) => m.relation_to_head === 'HEAD');
  const promptsFor = (m) => {
    const a = act(m.uuid);
    if (a.type === 'left') return [];
    return revisitPrompts({ ...m, ...(a.type === 'update' ? a.patch : {}) }, { lastVisit: household.date_of_visit, visitDate });
  };

  const save = async () => {
    setBusy(true);
    try {
      const changes = [];
      if (outcome === 'VISITED') {
        if (hhPatch && Object.keys(hhPatch).length) changes.push({ type: 'household', patch: hhPatch });
        for (const m of members) {
          const a = act(m.uuid);
          if (a.type === 'update') changes.push({ type: 'update', resident: m, patch: a.patch });
          if (a.type === 'left') changes.push({ type: 'left', resident: m, reason: a.reason });
        }
        for (const member of added) changes.push({ type: 'add', member });
      }
      const change = visitChange({
        household, members, round, date_of_visit: localISODate(), outcome,
        attempts: (visit?.attempts ?? 0) + 1, notice_given: notice, changes, existingVisit: visit ?? null,
      });
      await store.commitChange(change);
      await engine.refresh();
      engine.run();
      showToast({ type: 'success', message: `Saved visit to ${household.household_no}` });
      navigate('/round');
    } catch (err) {
      setError(err.message || 'Could not save the visit.');
    } finally { setBusy(false); }
  };

  const visited = outcome === 'VISITED';
  return (
    <div className="page-stack w-full" data-revisit-page>
      <Card><CardContent className="space-y-1 p-4">
        <p className="text-lg font-bold" data-visit-head>{head ? `${head.last_name}, ${head.first_name}` : 'No head yet'}</p>
        <p className="tabular-nums">{household.household_no}</p>
        <p>{zoneName(household.zone_id)}{household.address_line ? `, ${household.address_line}` : ''}</p>
        <p className="text-muted-foreground">{round.name}{visit ? ` · earlier try: ${VISIT_OUTCOMES.find((o) => o.code === visit.outcome)?.label}` : ''}</p>
        {visit?.snapshot && <Link to={`/print/visit/${visit.uuid}`} className="inline-flex min-h-12 items-center gap-1 font-bold text-primary">Print the form from that visit</Link>}
      </CardContent></Card>

      <ChipGroup label="Outcome of the visit" name="outcome" items={VISIT_OUTCOMES} face={(it) => it.label} showSub={false} columns={2} value={outcome} onChange={setOutcome} required />

      {visited && (
        <>
          <section className="space-y-2" data-household-fields>
            <h3 className="text-lg font-bold">Household</h3>
            <p>Water {printCode(WATER_SOURCES, hhPatch?.water_source_code ?? household.water_source_code) || 'not stated'} &middot; Toilet {printCode(TOILET_FACILITIES, hhPatch?.toilet_facility_code ?? household.toilet_facility_code) || 'not stated'}{(hhPatch?.is_4ps_household ?? household.is_4ps_household) ? ' · 4Ps' : ''}</p>
            {hhPatch && <p className="font-bold text-primary" data-changed="household">Changed</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant={hhPatch ? 'outline' : 'default'} aria-pressed={!hhPatch} onClick={() => setHhPatch(null)}><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />No change</Button>
              <Button variant={hhPatch ? 'default' : 'outline'} aria-pressed={Boolean(hhPatch)} onClick={() => setDialog({ kind: 'household' })}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Update</Button>
            </div>
          </section>

          <h3 className="text-lg font-bold">Members</h3>
          <div className="space-y-3">
            {views.map((m) => {
              const a = act(m.uuid);
              return (
                <MemberCard key={m.uuid} member={m} asOf={asOf} className={a.type === 'left' ? 'opacity-70' : undefined}>
                  <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label={`Visit choice for ${m.first_name}`} data-member-actions>
                    <Button variant={a.type === 'none' ? 'default' : 'outline'} aria-pressed={a.type === 'none'} onClick={() => setAct(m.uuid, { type: 'none' })}><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />No change</Button>
                    <Button variant={a.type === 'update' ? 'default' : 'outline'} aria-pressed={a.type === 'update'} onClick={() => setDialog({ kind: 'update', member: m })}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Update</Button>
                    <Button variant={a.type === 'left' ? 'default' : 'outline'} aria-pressed={a.type === 'left'} onClick={() => setDialog({ kind: 'left', member: m })}><Icon.LeftHousehold size={20} strokeWidth={2} aria-hidden="true" />Left household</Button>
                  </div>
                  {promptsFor(m).length > 0 && (
                    <ul className="space-y-2" data-prompts>
                      {promptsFor(m).map((p) => (
                        <li key={p.code} className="space-y-2 rounded-lg bg-muted p-3" data-prompt={p.code}>
                          <p className="flex gap-2 font-bold"><Icon.Info size={20} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" /><span>{p.text}</span></p>
                          {p.kind === 'ask' && (
                            <div className="flex flex-wrap gap-2">
                              {p.options.map((o) => (
                                <Button key={o.code} variant="outline" onClick={() => {
                                  addPatch(m.uuid, { is_pregnant: false, lmp_date: null });
                                  if (o.code === 'DELIVERED') setDialog({ kind: 'add' });
                                }}>{o.label}</Button>
                              ))}
                            </div>
                          )}
                          {p.kind === 'suggest' && <Button variant="outline" onClick={() => addPatch(m.uuid, p.patch)}>{p.label}</Button>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {a.type === 'update' && <p className="font-bold text-primary" data-member-changes>Changed: {Object.keys(a.patch).map((f) => FIELD_LABEL[f] ?? f).join(', ')}</p>}
                  {a.type === 'left' && <p className="font-bold text-primary" data-member-changes>Left: {LEAVE_REASONS.find((r) => r.code === a.reason)?.label}</p>}
                </MemberCard>
              );
            })}
            {added.map((m, i) => (
              <Card key={`${m.first_name}-${i}`} data-new-member><CardContent className="space-y-1 p-4">
                <p className="text-lg font-bold">{m.last_name}, {m.first_name}</p>
                <p className="font-bold text-primary">New member</p>
                <Button variant="outline" onClick={() => setAdded((l) => l.filter((_, j) => j !== i))}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />Remove</Button>
              </CardContent></Card>
            ))}
          </div>
          <Button variant="outline" size="field" onClick={() => setDialog({ kind: 'add' })}><Icon.AddMember size={20} strokeWidth={2} aria-hidden="true" />Add member</Button>

          <label className="flex min-h-12 items-center gap-3 font-bold">
            <input type="checkbox" className="h-6 w-6" checked={notice} onChange={(e) => setNotice(e.target.checked)} data-notice />
            The privacy notice was read to the household
          </label>
        </>
      )}

      <div className="action-bar sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-border bg-background px-4 py-2 md:bottom-0 md:mx-0 md:px-0 md:py-3">
        <Button size="lg" className="w-full md:w-auto" disabled={!outcome || busy} onClick={save} data-save-visit>
          <Icon.SavedOnPhone size={20} strokeWidth={2} aria-hidden="true" />{visited ? 'Save visit' : outcome ? `Save as ${VISIT_OUTCOMES.find((o) => o.code === outcome).label.toLowerCase()}` : 'Save visit'}
        </Button>
      </div>

      {dialog?.kind === 'update' && (
        <MemberUpdateDialog key={dialog.member.uuid} member={dialog.member} open onClose={() => setDialog(null)}
          onSave={(patch) => { setAct(dialog.member.uuid, { type: 'update', patch }); setDialog(null); }} />
      )}
      {dialog?.kind === 'left' && (
        <LeftDialog member={dialog.member} onClose={() => setDialog(null)} onSave={(reason) => { setAct(dialog.member.uuid, { type: 'left', reason }); setDialog(null); }} />
      )}
      {dialog?.kind === 'household' && (
        <HouseholdDialog household={household} onClose={() => setDialog(null)} onSave={(patch) => { setHhPatch(Object.keys(patch).length ? patch : null); setDialog(null); }} />
      )}
      {dialog?.kind === 'add' && (
        <AddMemberDialog household={household} members={members} onClose={() => setDialog(null)} onSave={(m) => { setAdded((l) => [...l, m]); setDialog(null); }} />
      )}
    </div>
  );
}

function LeftDialog({ member, onClose, onSave }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-left-dialog>
        <DialogHeader><DialogTitle>{member.first_name} left the household</DialogTitle><DialogDescription>Choose why. The record stays in the system as inactive.</DialogDescription></DialogHeader>
        <ChipGroup label="Reason" name="leave_reason" items={LEAVE_REASONS} face={(it) => it.label} showSub={false} columns={1} value={reason} onChange={setReason} required />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />Cancel</Button>
          <Button disabled={!reason} onClick={() => onSave(reason)}><Icon.LeftHousehold size={20} strokeWidth={2} aria-hidden="true" />Mark as left</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HouseholdDialog({ household, onClose, onSave }) {
  const [d, setD] = useState({ water_source_code: household.water_source_code ?? '', toilet_facility_code: household.toilet_facility_code ?? '', is_4ps_household: Boolean(household.is_4ps_household) });
  const save = () => {
    const patch = {};
    if ((d.water_source_code || null) !== (household.water_source_code ?? null)) patch.water_source_code = d.water_source_code || null;
    if ((d.toilet_facility_code || null) !== (household.toilet_facility_code ?? null)) patch.toilet_facility_code = d.toilet_facility_code || null;
    if (d.is_4ps_household !== Boolean(household.is_4ps_household)) patch.is_4ps_household = d.is_4ps_household;
    onSave(patch);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" data-household-dialog>
        <DialogHeader><DialogTitle>Update the household</DialogTitle><DialogDescription>Change only what is different now.</DialogDescription></DialogHeader>
        <ChipGroup label="Water source" name="water_source_code" items={WATER_SOURCES} columns={2} value={d.water_source_code} onChange={(v) => setD({ ...d, water_source_code: v })} />
        <ChipGroup label="Toilet facility" name="toilet_facility_code" items={TOILET_FACILITIES} value={d.toilet_facility_code} onChange={(v) => setD({ ...d, toilet_facility_code: v })} />
        <ChipGroup label="4Ps household" name="is_4ps_household" columns={2} items={[{ code: 'N', label: 'No', paper_label: 'No', print_code: 'N' }, { code: 'Y', label: 'Yes', paper_label: 'Yes', print_code: 'Y' }]} value={d.is_4ps_household ? 'Y' : 'N'} onChange={(v) => setD({ ...d, is_4ps_household: v === 'Y' })} />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />Cancel</Button>
          <Button onClick={save}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Save update</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A new member (newborn, new spouse, relative moving in). Duplicate check runs against the phone first (BUILD_PLAN.md 8.3). */
function AddMemberDialog({ household, members, onClose, onSave }) {
  const [m, setM] = useState({ last_name: members[0]?.last_name ?? '', first_name: '', birth_date: '', sex: '', relation_to_head: '', relation_other: '' });
  const [error, setError] = useState('');
  const save = async () => {
    if (!m.last_name.trim() || !m.first_name.trim() || !m.birth_date || !m.sex || !m.relation_to_head) { setError('Fill in the name, birth date, sex, and relation.'); return; }
    if (m.relation_to_head === 'OTHER' && !m.relation_other.trim()) { setError('Say how this person is related.'); return; }
    if (m.birth_date > localISODate()) { setError('The birth date cannot be in the future.'); return; }
    const twin = (await store.listResidents()).find((r) => r.is_active !== false && r.last_name.toLowerCase() === m.last_name.trim().toLowerCase()
      && r.first_name.toLowerCase() === m.first_name.trim().toLowerCase() && r.birth_date === m.birth_date);
    if (twin) { setError('This person is already on this phone. Move them with Update or Left household instead of adding them again.'); return; }
    onSave({
      last_name: m.last_name.trim(), first_name: m.first_name.trim(), birth_date: m.birth_date, sex: m.sex,
      relation_to_head: m.relation_to_head, ...(m.relation_to_head === 'OTHER' ? { relation_other: m.relation_other.trim() } : {}),
      civil_status_code: 'S', education_code: 'N', medical_conditions: [], household_uuid: household.uuid,
    });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" data-add-dialog>
        <DialogHeader><DialogTitle>Add a member</DialogTitle><DialogDescription>Newborn, new spouse, or a relative moving in. More details can be added later.</DialogDescription></DialogHeader>
        {error && <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="space-y-2"><Label htmlFor="am-last" className="text-base font-bold">Last name</Label><Input id="am-last" value={m.last_name} onChange={(e) => setM({ ...m, last_name: e.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="am-first" className="text-base font-bold">First name</Label><Input id="am-first" value={m.first_name} onChange={(e) => setM({ ...m, first_name: e.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="am-birth" className="text-base font-bold">Birth date</Label><Input id="am-birth" type="date" value={m.birth_date} onChange={(e) => setM({ ...m, birth_date: e.target.value })} /></div>
        <ChipGroup label="Sex" name="sex" items={SEXES} face={(it) => it.label} showSub={false} columns={2} value={m.sex} onChange={(v) => setM({ ...m, sex: v })} required />
        <ChipGroup label="Relation to the head" name="relation_to_head" items={NEW_MEMBER_RELATIONS} face={(it) => it.print_code} columns={2} value={m.relation_to_head} onChange={(v) => setM({ ...m, relation_to_head: v })} required />
        {m.relation_to_head === 'OTHER' && <div className="space-y-2"><Label htmlFor="am-other" className="text-base font-bold">How related</Label><Input id="am-other" value={m.relation_other} onChange={(e) => setM({ ...m, relation_other: e.target.value })} /></div>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />Cancel</Button>
          <Button onClick={save}><Icon.AddMember size={20} strokeWidth={2} aria-hidden="true" />Add member</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
