import { useSyncExternalStore } from 'react';
import { api } from '../api.js';
import { LocalStore } from '../db/store.js';
import { SyncEngine } from './engine.js';
import * as ops from './ops.js';

// One local database and one sync engine for the whole app.
export const store = new LocalStore();
export const engine = new SyncEngine({ store, api, label: typeof navigator === 'undefined' ? '' : navigator.userAgent.slice(0, 100) });

/** Live sync state for the UI: { phase, pending, attention, lastSyncAt, error }. */
export function useSyncState() {
  return useSyncExternalStore((fn) => engine.subscribe(fn), () => engine.state);
}

/**
 * Test hook for Playwright. Off unless localStorage has bhc.e2e = 1, so normal use never exposes the store.
 * The PIN screen arrives with T23; until then the specs unlock the store through this hook.
 */
export function installE2eHook() {
  try {
    if (localStorage.getItem('bhc.e2e') !== '1') return;
  } catch { return; }
  window.__bhc = {
    store, engine, ops,
    async setup(pin) {
      if (await store.hasPin()) await store.unlock(pin); else await store.setPin(pin);
      await engine.refresh();
      return engine.startAuto();
    },
    async encode(household, members) {
      await store.commitChange(ops.newHouseholdChange(household, members));
      await engine.refresh();
    },
  };
}
