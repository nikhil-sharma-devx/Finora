import type { SQLiteDatabase } from 'expo-sqlite';
import type { AppStateStatus } from 'react-native';

import { startWidgetAutoRefresh, WIDGET_CHANGE_DEBOUNCE_MS, type WidgetRefreshDeps } from '../widget-bridge';

jest.mock('../widget-update', () => ({ requestFinoraWidgetUpdate: jest.fn() }));

function setup() {
  const db = {} as SQLiteDatabase;
  let change: () => void = () => {};
  let appState: (state: AppStateStatus) => void = () => {};
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const update = jest.fn(() => Promise.resolve());
  const deps: WidgetRefreshDeps = {
    update,
    subscribeChanges: (l) => {
      change = l;
      return () => {
        change = () => {};
      };
    },
    subscribeAppState: (l) => {
      appState = l;
      return () => {
        appState = () => {};
      };
    },
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      (h as { cleared: boolean }).cleared = true;
    },
  };
  const live = () => timers.filter((t) => !t.cleared);
  return { db, deps, update, timers, live, fire: () => change(), setState: (s: AppStateStatus) => appState(s) };
}

describe('widget auto-refresh', () => {
  it('debounces a burst of local changes into one redraw', () => {
    const t = setup();
    startWidgetAutoRefresh(t.db, t.deps);
    t.fire();
    t.fire();
    t.fire();
    expect(t.live()).toHaveLength(1);
    expect(t.live()[0].ms).toBe(WIDGET_CHANGE_DEBOUNCE_MS);
    t.live()[0].fn();
    expect(t.update).toHaveBeenCalledTimes(1);
  });

  it('redraws at once when the app goes to the background', () => {
    const t = setup();
    startWidgetAutoRefresh(t.db, t.deps);
    t.fire();
    t.setState('background');
    expect(t.update).toHaveBeenCalledTimes(1);
    expect(t.live()).toHaveLength(0);
  });

  it('stops listening when stopped', () => {
    const t = setup();
    const { stop } = startWidgetAutoRefresh(t.db, t.deps);
    t.fire();
    stop();
    expect(t.live()).toHaveLength(0);
    t.fire();
    t.setState('background');
    expect(t.update).not.toHaveBeenCalled();
  });
});
