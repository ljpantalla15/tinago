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
      <button type="button" onClick={onClick} className="list-row font-bold">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-muted text-foreground"><Glyph size={20} strokeWidth={2} /></span>
        <span className="list-row-body">{label}{detail && <span className="block text-sm font-normal text-muted-foreground">{detail}</span>}</span>
        <Icon.Next size={20} strokeWidth={2} aria-hidden="true" className="text-muted-foreground" />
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
    <div className="grid w-full grid-cols-[minmax(0,1fr)] items-start gap-5 md:grid-cols-2">
      <Card>
        <CardContent className="flex items-center gap-4 p-5">
          <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-xl text-primary-foreground font-bold">{user.full_name?.charAt(0)}</span>
          <div>
          <p className="text-lg font-bold" data-me-name>{user.full_name}</p>
          <p>{ROLE_LABEL[user.role] || user.role}</p>
          <p>{scope}</p>
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="sync-h" className="space-y-3 rounded-lg border border-border bg-card p-5" data-sync-section>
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

      <ul className="group-box md:col-span-2">
        {user.role === 'BHW' && <Row icon={Icon.NeedsCheck} label="Needs attention" detail={sync.attention > 0 ? `${sync.attention} waiting` : 'Nothing waiting'} onClick={() => navigate('/attention')} />}
        {user.role === 'BHW' && <Row icon={Icon.Info} label="Data requests" detail="Residents who ask to see, correct, or remove their data" onClick={() => navigate('/requests')} />}
        {canInstall && <Row icon={Icon.Install} label="Install app" detail="Add it to your home screen" onClick={install} />}
        <Row icon={Icon.Help} label="Help" detail="Step by step guides" onClick={() => navigate('/help')} />
        <Row icon={Icon.Info} label="Replay tour" detail="See the quick tour again" onClick={() => { navigate('/'); window.dispatchEvent(new Event(TOUR_REPLAY_EVENT)); }} />
        <Row icon={Icon.Password} label="Change password" onClick={() => setPwOpen(true)} />
        <Row icon={Icon.Info} label="Data privacy notice" onClick={() => setPrivacyOpen(true)} />
      </ul>

      {showIosHint && <p data-ios-hint>To install on iPhone: tap Share, then Add to Home Screen.</p>}

      <Button size="field" variant="outline" className="md:col-span-2 md:justify-self-start" onClick={handleLogout}>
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
