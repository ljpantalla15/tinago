import { useEffect, useState } from 'react';

// Install prompt (BUILD_PLAN.md 6.3). Chrome on Android fires beforeinstallprompt once, early,
// so the listener lives at module level and components read the saved event.
let deferred = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; emit(); });
}

export const isStandalone = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);

export const isIos = () => typeof navigator !== 'undefined'
  && /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

/** { canInstall, install, showIosHint }. iOS Safari has no install event, so it gets a hint instead. */
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const fn = () => tick((n) => n + 1); listeners.add(fn); return () => listeners.delete(fn); }, []);
  const standalone = isStandalone();
  return {
    canInstall: Boolean(deferred) && !standalone,
    showIosHint: isIos() && !standalone,
    install: async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      emit();
    },
  };
}
