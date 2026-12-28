import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Icon } from '@/lib/icons';
import { useOnline } from '@/lib/useOnline';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useInstall } from '@/pwa/install';
import { engine, store, useSyncState } from '@/sync/instance';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { SyncChip } from '@/components/SyncChip';
import { ChangePasswordDialog } from '../components/ChangePasswordDialog.jsx';
import { TOUR_REPLAY_EVENT } from '@/lib/tour';
import { PrivacyNoticeDialog } from '../components/PrivacyNotice.jsx';

const ROLE_LABEL = { BHW: 'Barangay health worker', ADMIN: 'Administrator' };

function Row({ icon: Glyph, label, detail, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 py-2 text-left font-bold">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary"><Glyph size={20} strokeWidth={2} /></span>
        <span className="flex-1">{label}{detail && <span className="block font-normal">{detail}</span>}</span>
        <Icon.Next size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    </li>
  );
}

/** Me: who is signed in, sync status, password, privacy notice, log out (BUILD_PLAN.md 5.3). */
export function MePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const online = useOnline();
  const { canInstall, install, showIosHint } = useInstall();
  const sync = useSyncState();
  const [pwOpen, setPwOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const scope = user.role === 'BHW'
    ? ((user.zone_ids || []).length ? `Zone ${user.zone_ids.join(', ')}` : 'No zone assigned')
    : 'All zones, read only';
  const [warnOpen, setWarnOpen] = useState(false);
  const finishLogout = async () => { await store.wipe(); await logout(); navigate('/login'); }; // data leaves the phone with the person
  // Send what is waiting first. If anything is still unsent or unchecked, warn before the wipe (BUILD_PLAN.md 7.9).
  const handleLogout = async () => {
    if (store.unlocked) {
      if (online) await engine.run();
      await engine.refresh();
      if (engine.state.pending > 0 || engine.state.attention > 0) { setWarnOpen(true); return; }
    }
    await finishLogout();
  };

  return (
    <div className="mx-auto grid w-full max-w-4xl items-start gap-4 md:grid-cols-2">
      <Card>
        <CardContent className="flex items-center gap-4 p-4">
          <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-2xl font-bold text-primary-foreground">{user.full_name?.charAt(0)}</span>
          <div>
          <p className="text-lg font-bold" data-me-name>{user.full_name}</p>
          <p>{ROLE_LABEL[user.role] || user.role}</p>
          <p>{scope}</p>
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="sync-h" className="space-y-2 rounded-xl border border-border bg-card p-4" data-sync-section>
        <h2 id="sync-h" className="text-lg font-bold">Sync</h2>
        <div className="flex flex-wrap items-center gap-2">
          {online && sync.pending === 0 ? <SyncChip state="synced" /> : <SyncChip state={sync.phase === 'syncing' ? 'syncing' : 'saved'} />}
          <span data-sync-status>
            {!online ? 'Offline. Changes will send when a connection returns.'
              : sync.phase === 'locked' ? 'Locked. Enter the PIN to sync.'
              : sync.phase === 'revoked' ? 'This device was revoked. Ask an Admin.'
              : sync.phase === 'error' ? `Could not sync. ${sync.error}`
              : sync.pending > 0 ? `${sync.pending} waiting to send.` : 'Nothing waiting to sync.'}
          </span>
        </div>
        <p>{sync.lastSyncAt ? `Last sync ${new Date(sync.lastSyncAt).toLocaleString()}` : 'Not synced on this phone yet.'}</p>
        {sync.attention > 0 && <p className="font-bold">{sync.attention} {sync.attention === 1 ? 'record needs' : 'records need'} your check.</p>}
        <Button variant="outline" onClick={() => engine.run()} disabled={!online || sync.phase === 'syncing'}>
          <Icon.Sync size={20} strokeWidth={2} aria-hidden="true" />Sync now
        </Button>
      </section>

      <ul className="divide-y divide-border rounded-xl border border-border bg-card px-4">
        {user.role === 'BHW' && <Row icon={Icon.NeedsCheck} label="Needs attention" detail={sync.attention > 0 ? `${sync.attention} waiting` : 'Nothing waiting'} onClick={() => navigate('/attention')} />}
        {user.role === 'BHW' && <Row icon={Icon.Info} label="Data requests" detail="Residents who ask to see, correct, or remove their data" onClick={() => navigate('/requests')} />}
        {canInstall && <Row icon={Icon.Install} label="Install app" detail="Add it to your home screen" onClick={install} />}
        <Row icon={Icon.Help} label="Help" detail="Step by step guides" onClick={() => navigate('/help')} />
        <Row icon={Icon.Info} label="Replay tour" detail="See the quick tour again" onClick={() => { navigate('/'); window.dispatchEvent(new Event(TOUR_REPLAY_EVENT)); }} />
        <Row icon={Icon.Password} label="Change password" onClick={() => setPwOpen(true)} />
        <Row icon={Icon.Info} label="Data privacy notice" onClick={() => setPrivacyOpen(true)} />
      </ul>

      {showIosHint && <p data-ios-hint>To install on iPhone: tap Share, then Add to Home Screen.</p>}

      <Button size="field" variant="outline" onClick={handleLogout}>
        <Icon.LogOut size={20} strokeWidth={2} aria-hidden="true" />Log out
      </Button>

      <AlertDialog open={warnOpen} onOpenChange={setWarnOpen}>
        <AlertDialogContent data-logout-warning>
          <AlertDialogHeader>
            <AlertDialogTitle>Some changes were not sent</AlertDialogTitle>
            <AlertDialogDescription>
              {sync.pending} waiting to send and {sync.attention} to check. If you log out now, they are removed from this phone and lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay signed in</AlertDialogCancel>
            <AlertDialogAction onClick={finishLogout}>Log out and remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ChangePasswordDialog isOpen={pwOpen} onClose={() => setPwOpen(false)} />
      <PrivacyNoticeDialog isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </div>
  );
}
