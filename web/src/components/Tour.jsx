import React, { useCallback, useEffect, useRef, useState } from 'react';
import { tourStepsFor } from '@bhc/shared';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';
import { Icon } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { TOUR_REPLAY_EVENT, findTourTarget, nextStep, prevStep, shouldAutoStart, tourSeenKey } from '@/lib/tour';

const readLocal = (key) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const privacyKey = (userId) => `bhc.privacy.ack.${userId}`;

/**
 * First-run tour. One card at the bottom of the screen, one step at a time, with the target outlined.
 * Starts once per account (server flag, with a copy on this phone for offline), and again from "Replay tour" on Me.
 */
export function Tour() {
  const { user } = useAuth();
  const steps = tourStepsFor(user.role);
  const [index, setIndex] = useState(null); // null: closed
  const [atTop, setAtTop] = useState(false); // the card moves up when the target is inside the page, so it never covers it
  const cardRef = useRef(null);
  const returnFocus = useRef(null);
  const privacyDone = () => readLocal(privacyKey(user.id));

  const open = useCallback(() => {
    returnFocus.current = document.activeElement;
    setIndex(0);
  }, []);

  // First sign-in: wait until the privacy notice is acknowledged, so two dialogs never stack.
  useEffect(() => {
    const tryStart = () => {
      if (privacyDone() && shouldAutoStart({ user, localSeen: readLocal(tourSeenKey(user.id)) })) open();
    };
    tryStart();
    window.addEventListener('bhc_privacy_ack', tryStart);
    return () => window.removeEventListener('bhc_privacy_ack', tryStart);
  }, [user?.id, user?.tour_seen_at, open]);

  useEffect(() => {
    window.addEventListener(TOUR_REPLAY_EVENT, open);
    return () => window.removeEventListener(TOUR_REPLAY_EVENT, open);
  }, [open]);

  // Outline the target of the current step, and move focus to the card.
  useEffect(() => {
    if (index === null) return undefined;
    const el = findTourTarget(document, steps[index]?.target);
    const inPage = Boolean(el?.closest('main'));
    setAtTop(inPage);
    if (inPage) el.scrollIntoView({ block: 'end' });
    el?.setAttribute('data-tour-current', '');
    cardRef.current?.focus();
    return () => el?.removeAttribute('data-tour-current');
  }, [index, steps]);

  const close = async () => {
    setIndex(null);
    returnFocus.current?.focus?.();
    if (readLocal(tourSeenKey(user.id)) || user.tour_seen_at) return; // a replay changes nothing
    try { localStorage.setItem(tourSeenKey(user.id), '1'); } catch { /* storage blocked */ }
    try {
      const { tour_seen_at } = await api('/api/me/tour', { method: 'PATCH' });
      const stored = { ...user, tour_seen_at };
      sessionStorage.setItem('bhc_user', JSON.stringify(stored));
      window.dispatchEvent(new Event('bhc_auth_change'));
    } catch { /* offline: the copy on this phone keeps the tour hidden */ }
  };

  if (index === null || steps.length === 0) return null;
  const step = steps[index];
  const last = nextStep(index, steps.length) === null;

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-labelledby="tour-title"
      tabIndex={-1}
      data-tour-card
      onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
      className={`fixed inset-x-3 z-50 mx-auto max-w-md space-y-3 rounded-md border-2 border-primary bg-background p-4 outline-none ${atTop ? 'top-20' : 'bottom-24 md:bottom-6'}`}
    >
      <p className="font-bold" data-tour-count>Step {index + 1} of {steps.length}</p>
      <h2 id="tour-title" className="text-lg font-bold">{step.title}</h2>
      <p>{step.text}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={close} data-tour-skip>Skip tour</Button>
        {index > 0 && (
          <Button variant="outline" onClick={() => setIndex(prevStep(index))} data-tour-back>
            <Icon.Back size={20} strokeWidth={2} aria-hidden="true" />Back
          </Button>
        )}
        {last
          ? <Button onClick={close} data-tour-done><Icon.NoChange size={20} strokeWidth={2} aria-hidden="true" />Finish tour</Button>
          : <Button onClick={() => setIndex(nextStep(index, steps.length))} data-tour-next>Next<Icon.Next size={20} strokeWidth={2} aria-hidden="true" /></Button>}
      </div>
    </div>
  );
}
