import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { store, engine, useSyncState } from '@/sync/instance';
import { useAuth } from '@/context/AuthContext.jsx';
import { PIN_RE } from '@/db/crypto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Icon } from '@/lib/icons';

/**
 * Guards the screens that work from the phone's local database (BHW).
 * First time on this phone: choose a 6-digit PIN. Later: enter it. The PIN unlocks the encrypted data.
 * 5 wrong PINs wipe the phone (unsent changes stay locked). After 7 days offline, or when the device is revoked, a new online login is needed.
 */
export function LocalGate({ user, children }) {
  const [status, setStatus] = useState(store.unlocked ? 'ready' : 'loading'); // loading | setup | locked | ready
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sync = useSyncState();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const leave = async () => { await logout(); navigate('/login'); };

  useEffect(() => {
    if (store.unlocked) { setStatus('ready'); return undefined; }
    let cancelled = false;
    (async () => {
      const owner = await store.getMeta('user_id');
      // Another worker signed in on this phone: their data is not for this account.
      if (owner !== undefined && String(owner) !== String(user.id)) await store.wipe();
      if (cancelled) return;
      if (await store.isSealed()) setStatus('sealed');
      else if (await store.offlineExpired()) setStatus('expired');
      else setStatus((await store.hasPin()) ? 'locked' : 'setup');
    })();
    return () => { cancelled = true; };
  }, [user.id]);

  useEffect(() => {
    if (status === 'ready') { engine.refresh(); engine.startAuto(); }
  }, [status]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!PIN_RE.test(pin)) { setError('The PIN must be exactly 6 digits.'); return; }
    if (status === 'setup' && pin !== confirm) { setError('The two PINs are different. Type the same PIN twice.'); return; }
    setBusy(true);
    try {
      if (status === 'setup') { await store.setPin(pin); await store.setMeta('user_id', user.id); await store.recordOnlineLogin(); } else await store.unlock(pin);
      setStatus('ready');
    } catch (err) {
      if (err.name === 'SealedError') setStatus('sealed');
      else setError(err.message);
    } finally { setBusy(false); setPin(''); setConfirm(''); }
  };

  if (sync.phase === 'revoked') return <Stop title="This phone was removed by an Admin" text="The data on this phone was wiped. Ask an Admin to add the phone again." onLeave={leave} />;
  if (status === 'ready') return children;
  if (status === 'sealed') return <Stop title="The PIN was wrong too many times" text="The data on this phone was removed. Changes not yet sent are kept locked. Log in again online, then enter your PIN to send them." onLeave={leave} />;
  if (status === 'expired') return <Stop title="Log in again" text="It has been more than 7 days since your last online login. Connect to the internet and log in." onLeave={leave} />;
  if (status === 'loading') return <p>Opening the phone database</p>;

  const setup = status === 'setup';
  return (
    <form onSubmit={submit} className="mx-auto max-w-md space-y-4" data-local-gate={status} noValidate>
      <h2 className="text-xl font-bold">{setup ? 'Set a PIN for this phone' : 'Enter your PIN'}</h2>
      <p>{setup ? 'The PIN locks the resident data saved on this phone. Choose 6 digits and remember them.' : 'Enter the 6-digit PIN to open the data on this phone.'}</p>
      {error && (
        <Alert variant="destructive" role="alert">
          <Icon.Error size={20} strokeWidth={2} aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="gate-pin" className="text-base font-bold">PIN</Label>
        <Input id="gate-pin" type="password" inputMode="numeric" autoComplete={setup ? 'new-password' : 'current-password'} maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoFocus />
      </div>
      {setup && (
        <div className="space-y-2">
          <Label htmlFor="gate-pin2" className="text-base font-bold">Type the PIN again</Label>
          <Input id="gate-pin2" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ''))} />
        </div>
      )}
      <Button type="submit" size="field" disabled={busy}>{setup ? 'Set PIN' : 'Unlock'}</Button>
    </form>
  );
}

function Stop({ title, text, onLeave }) {
  return (
    <div className="mx-auto max-w-md space-y-4" data-local-stop>
      <h2 className="text-xl font-bold">{title}</h2>
      <p>{text}</p>
      <Button size="field" onClick={onLeave}><Icon.LogOut size={20} strokeWidth={2} aria-hidden="true" />Log in again</Button>
    </div>
  );
}
