import type { SQLiteDatabase } from 'expo-sqlite';
import type { AppStateStatus } from 'react-native';

import { DIGEST_CHANGE_DEBOUNCE_MS, digestActionFor, startDigestAutoRefresh, type DigestRefreshDeps } from '../digest-refresh';

jest.mock('../daily-digest', () => ({ rescheduleDailyDigest: jest.fn(async () => {}) }));
jest.mock('@/features/privacy/privacy', () => ({ usePrivacy: () => ({ hidden: false, startHidden: false }) }));
jest.mock('@/features/settings/settings-context', () => ({ useSettings: () => ({ currency: 'INR' }) }));

function harness() {
  let change: (() => void) | null = null;
  let appState: ((s: AppStateStatus) => void) | null = null;
  const timers = new Map<number, () => void>();
  let nextId = 1;
  const deps: DigestRefreshDeps = {
    reschedule: jest.fn(async () => {}),
    subscribeChanges: (l) => {
      change = l;
      return () => (change = null);
    },
    subscribeAppState: (l) => {
      appState = l;
      return () => (appState = null);
    },
    setTimer: (fn, ms) => {
      expect(ms).toBe(DIGEST_CHANGE_DEBOUNCE_MS);
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => void timers.delete(id as number),
  };
  const db = {} as SQLiteDatabase;
  const stop = startDigestAutoRefresh(db, deps);
  return {
    deps,
    db,
    stop,
    change: () => change?.(),
    appState: (s: AppStateStatus) => appState?.(s),
    fireTimers: () => [...timers.entries()].forEach(([id, fn]) => (timers.delete(id), fn())),
    pending: () => timers.size,
    subscribed: () => change !== null && appState !== null,
  };
}

describe('digest auto refresh', () => {
  it('maps app states to actions', () => {
    expect(digestActionFor('active')).toBe('refresh');
    expect(digestActionFor('background')).toBe('flush');
    expect(digestActionFor('inactive')).toBe('flush');
    expect(digestActionFor('unknown')).toBeNull();
  });

  it('re-plans once after a burst of data changes', () => {
    const h = harness();
    h.change();
    h.change();
    h.change();
    expect(h.deps.reschedule).not.toHaveBeenCalled();
    expect(h.pending()).toBe(1);
    h.fireTimers();
    expect(h.deps.reschedule).toHaveBeenCalledTimes(1);
    expect(h.deps.reschedule).toHaveBeenCalledWith(h.db);
  });

  it('re-plans straight away when the app leaves the foreground, dropping the pending debounce', () => {
    const h = harness();
    h.change();
    h.appState('inactive');
    expect(h.deps.reschedule).toHaveBeenCalledTimes(1);
    expect(h.pending()).toBe(0);
    h.appState('background');
    expect(h.deps.reschedule).toHaveBeenCalledTimes(2);
  });

  it('re-plans on returning to the app', () => {
    const h = harness();
    h.appState('active');
    expect(h.deps.reschedule).toHaveBeenCalledTimes(1);
  });

  it('stops listening and cancels a pending re-plan when stopped', () => {
    const h = harness();
    h.change();
    h.stop();
    expect(h.subscribed()).toBe(false);
    expect(h.pending()).toBe(0);
  });
});
