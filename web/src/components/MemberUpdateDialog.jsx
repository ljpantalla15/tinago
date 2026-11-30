import React, { useState } from 'react';
import { CIVIL_STATUSES, EDUCATION_LEVELS } from '@bhc/shared';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Icon } from '@/lib/icons';
import { ChipGroup } from '@/components/ChipGroup.jsx';

/** Fields a BHW can change at a revisit. Name, birth date and sex stay as they are. */
export const UPDATE_FIELDS = ['civil_status_code', 'education_code', 'occupation', 'philhealth_id', 'is_pregnant', 'lmp_date', 'is_pwd'];
export const FIELD_LABEL = {
  civil_status_code: 'Civil status', education_code: 'Education', occupation: 'Occupation', philhealth_id: 'PhilHealth ID',
  is_pregnant: 'Pregnant', lmp_date: 'LMP', is_pwd: 'PWD', fp_status_code: 'Family planning status',
};
const same = (a, b) => (a ?? '') === (b ?? '');

/** Only the fields that differ from the saved member. */
export function diffMember(member, draft) {
  return Object.fromEntries(UPDATE_FIELDS.filter((f) => !same(member[f], draft[f]) && !(f === 'lmp_date' && !draft.is_pregnant && !member.lmp_date))
    .map((f) => [f, draft[f] === '' ? null : draft[f]]));
}

/** Update opens only that member's fields. Changed fields are marked (BUILD_PLAN.md 8.4 step 5). */
export function MemberUpdateDialog({ member, open, onClose, onSave }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(UPDATE_FIELDS.map((f) => [f, member[f] ?? (f === 'is_pregnant' || f === 'is_pwd' ? false : '')])));
  const [error, setError] = useState('');
  const set = (f, v) => setDraft((d) => ({ ...d, [f]: v, ...(f === 'is_pregnant' && !v ? { lmp_date: '' } : {}) }));
  const changed = (f) => !same(member[f], draft[f]);
  const mark = (f) => (changed(f) ? <p className="font-bold text-primary" data-changed={f}>Changed</p> : null);

  const save = () => {
    if (draft.philhealth_id && !/^\d{12}$/.test(draft.philhealth_id)) { setError('The PhilHealth ID must be 12 digits.'); return; }
    if (draft.is_pregnant && !draft.lmp_date) { setError('Enter the last menstrual period for a pregnant woman.'); return; }
    const patch = diffMember(member, draft);
    if (Object.keys(patch).length === 0) { setError('Nothing was changed. Choose No change instead.'); return; }
    onSave(patch);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto" data-update-dialog>
        <DialogHeader>
          <DialogTitle>Update {member.first_name}</DialogTitle>
          <DialogDescription>Change only what is different now.</DialogDescription>
        </DialogHeader>
        {error && <Alert variant="destructive" role="alert"><Icon.Error size={20} strokeWidth={2} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="space-y-1"><ChipGroup label="Civil status" name="civil_status_code" items={CIVIL_STATUSES} value={draft.civil_status_code} onChange={(v) => set('civil_status_code', v)} required />{mark('civil_status_code')}</div>
        <div className="space-y-1"><ChipGroup label="Education" name="education_code" items={EDUCATION_LEVELS} value={draft.education_code} onChange={(v) => set('education_code', v)} required />{mark('education_code')}</div>
        <div className="space-y-2">
          <Label htmlFor="mu-occupation" className="text-base font-bold">Occupation</Label>{mark('occupation')}
          <Input id="mu-occupation" value={draft.occupation ?? ''} onChange={(e) => set('occupation', e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="mu-philhealth" className="text-base font-bold">PhilHealth ID</Label>{mark('philhealth_id')}
          <Input id="mu-philhealth" inputMode="numeric" maxLength={12} value={draft.philhealth_id ?? ''} onChange={(e) => set('philhealth_id', e.target.value.replace(/\D/g, ''))} />
        </div>
        {member.sex === 'F' && (
          <>
            <div className="space-y-1"><ChipGroup label="Pregnant" name="is_pregnant" items={[{ code: 'N', label: 'No', paper_label: 'No', print_code: 'N' }, { code: 'Y', label: 'Yes', paper_label: 'Yes', print_code: 'Y' }]} columns={2}
              value={draft.is_pregnant ? 'Y' : 'N'} onChange={(v) => set('is_pregnant', v === 'Y')} />{mark('is_pregnant')}</div>
            {draft.is_pregnant && (
              <div className="space-y-2">
                <Label htmlFor="mu-lmp" className="text-base font-bold">Last menstrual period</Label>{mark('lmp_date')}
                <Input id="mu-lmp" type="date" value={draft.lmp_date ?? ''} onChange={(e) => set('lmp_date', e.target.value)} />
              </div>
            )}
          </>
        )}
        <div className="space-y-1"><ChipGroup label="Person with disability" name="is_pwd" items={[{ code: 'N', label: 'No', paper_label: 'No', print_code: 'N' }, { code: 'Y', label: 'Yes', paper_label: 'Yes', print_code: 'Y' }]} columns={2}
          value={draft.is_pwd ? 'Y' : 'N'} onChange={(v) => set('is_pwd', v === 'Y')} />{mark('is_pwd')}</div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}><Icon.Close size={20} strokeWidth={2} aria-hidden="true" />Cancel</Button>
          <Button onClick={save}><Icon.Edit size={20} strokeWidth={2} aria-hidden="true" />Save update</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
