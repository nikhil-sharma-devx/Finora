import type { SQLiteDatabase } from 'expo-sqlite';

import { createTransaction } from '@/db/repository';
import { nodeCryptoMock } from '@/test-utils/sqlite';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
void nodeCryptoMock;
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  scheduleNotificationAsync: jest.fn(async () => 'daily-digest'),
}));
jest.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  getStatusAsync: jest.fn(async () => 2),
  registerTaskAsync: jest.fn(async () => {}),
  unregisterTaskAsync: jest.fn(async () => {}),
}));
jest.mock('expo-task-manager', () => ({
  isAvailableAsync: jest.fn(async () => true),
  isTaskRegisteredAsync: jest.fn(async () => false),
  isTaskDefined: jest.fn(() => true),
}));
jest.mock('@/features/notifications/notifications', () => ({ DIGEST_CHANNEL_ID: 'digest' }));

type Digest = typeof import('../daily-digest');
type NotificationsMock = { [K in 'getPermissionsAsync' | 'cancelScheduledNotificationAsync' | 'scheduleNotificationAsync']: jest.Mock };
type BackgroundMock = { [K in 'getStatusAsync' | 'registerTaskAsync' | 'unregisterTaskAsync']: jest.Mock };
type TaskManagerMock = { [K in 'isAvailableAsync' | 'isTaskRegisteredAsync' | 'isTaskDefined']: jest.Mock };

/** A fresh copy of the module (it keeps per-launch state) with its mocks. */
function load() {
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports -- a fresh module registry needs require() */
  return {
    digest: require('../daily-digest') as Digest,
    notifications: require('expo-notifications') as NotificationsMock,
    background: require('expo-background-task') as BackgroundMock,
    tasks: require('expo-task-manager') as TaskManagerMock,
    repo: require('@/db/repository') as typeof import('@/db/repository'),
    sqlite: require('@/test-utils/sqlite') as typeof import('@/test-utils/sqlite'),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

const at = (h: number, m: number) => new Date(2026, 10, 27, h, m);

async function dbWithSpending(env: ReturnType<typeof load>): Promise<SQLiteDatabase> {
  const db = await env.sqlite.makeMigratedDb();
  const { createTransaction: create, saveBudget: budget, setSetting: set } = env.repo;
  const expense = { kind: 'expense' as const, categoryId: 'cat_other_expense', accountId: null, toAccountId: null, note: '' };
  await create(db, { ...expense, amountMinor: 100000, occurredOn: '2026-11-27' });
  await create(db, { ...expense, amountMinor: 24000, occurredOn: '2026-11-27' });
  await create(db, { ...expense, amountMinor: 1076000, occurredOn: '2026-11-03' });
  await budget(db, null, 2000000);
  await set(db, 'daily_digest', '1');
  return db;
}

const scheduled = (n: NotificationsMock) => n.scheduleNotificationAsync.mock.calls.map(([req]) => req);

describe('rescheduleDailyDigest', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('includes today’s spending so far, with the time it was read, when the digest fires today', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    const [req] = scheduled(env.notifications);
    expect(req.identifier).toBe('daily-digest');
    expect(req.trigger).toMatchObject({ type: 'date', date: at(21, 0) });
    expect(req.content).toEqual({
      title: 'Today so far',
      body: '₹1,240.00 spent so far today (as of 6:40 pm) · ₹8,000.00 left in your monthly budget.',
    });
  });

  it('uses general text when the digest is for tomorrow', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await env.digest.rescheduleDailyDigest(db, at(21, 30));
    const [req] = scheduled(env.notifications);
    expect(req.trigger.date).toEqual(new Date(2026, 10, 28, 21, 0));
    expect(req.content.title).toBe('Your day in Finora');
    expect(req.content.body).not.toMatch(/\d/);
  });

  it('respects privacy mode and the chosen currency and time', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await env.repo.setSetting(db, 'privacy_mode', '1');
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(scheduled(env.notifications)[0].content.body).toBe('2 expenses logged so far today (as of 6:40 pm). Open Finora to see the details.');

    await env.repo.setSetting(db, 'privacy_mode', '0');
    await env.repo.setSetting(db, 'currency', 'USD');
    await env.repo.setSetting(db, 'daily_digest_time', '19:15');
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    const req = scheduled(env.notifications)[1];
    expect(req.trigger.date).toEqual(at(19, 15));
    expect(req.content.body).toContain('$1,240.00 spent so far today');
  });

  it('removes the digest when it is off or notifications are not allowed', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await env.repo.setSetting(db, 'daily_digest', '0');
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(env.notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('daily-digest');
    expect(env.notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    await env.repo.setSetting(db, 'daily_digest', '1');
    env.notifications.getPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(env.notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('cancels the local digest while Finora’s server sends it, and schedules it again when it stops', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await env.repo.setSetting(db, 'push_digest_server', '1');
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(env.notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('daily-digest');
    expect(env.notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    await env.repo.setSetting(db, 'push_digest_server', '0');
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(env.notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('works everything out before replacing the scheduled digest', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    const order: string[] = [];
    env.notifications.cancelScheduledNotificationAsync.mockImplementation(async () => void order.push('cancel'));
    env.notifications.scheduleNotificationAsync.mockImplementation(async () => void order.push('schedule'));
    await env.digest.rescheduleDailyDigest(db, at(18, 40));
    expect(order).toEqual(['cancel', 'schedule']);
  });

  it('merges a burst of calls and runs re-plans one at a time', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await Promise.all([1, 2, 3].map(() => env.digest.rescheduleDailyDigest(db, at(18, 40))));
    expect(env.notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    // A call made while a re-plan runs queues a second one that sees the newer data.
    const first = env.digest.rescheduleDailyDigest(db, at(18, 41));
    await Promise.resolve();
    await Promise.resolve();
    await createTransaction(db, { kind: 'expense', categoryId: 'cat_other_expense', accountId: null, toAccountId: null, note: '', amountMinor: 1000, occurredOn: '2026-11-27' });
    const second = env.digest.rescheduleDailyDigest(db, at(18, 42));
    await Promise.all([first, second]);
    const last = scheduled(env.notifications).at(-1);
    expect(last.content.body).toContain('₹1,250.00 spent so far today (as of 6:42 pm)');
  });

  it('logs scheduling failures instead of throwing', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    env.notifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error('boom'));
    await expect(env.digest.rescheduleDailyDigest(db, at(18, 40))).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith('Could not schedule the daily digest', expect.any(Error));
  });
});

describe('composeDigest', () => {
  it('only uses figures for a same-day digest', () => {
    const { composeDigest } = load().digest;
    const figures = { spentTodayMinor: 5000, expenseCountToday: 1, spentThisMonthMinor: 5000, monthlyBudgetMinor: null };
    const base = { time: { hour: 21, minute: 0 }, figures, currency: 'INR' as const, hideAmounts: false };
    expect(composeDigest({ ...base, now: at(9, 5) })).toMatchObject({ withFigures: true, content: { body: '₹50.00 spent so far today (as of 9:05 am) · ₹50.00 spent so far this month.' } });
    expect(composeDigest({ ...base, now: at(22, 0) })).toMatchObject({ withFigures: false, content: { title: 'Your day in Finora' } });
  });
});

describe('rescheduleDailyDigest across connections', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  // Regression: a re-plan requested on the background task's own connection (which is closed right
  // after) must not be merged into one waiting on the app's connection, or vice versa.
  it('does not share a waiting re-plan between two different database connections', async () => {
    const env = load();
    const appDb = await dbWithSpending(env);
    const taskDb = await dbWithSpending(env);
    await Promise.all([env.digest.rescheduleDailyDigest(appDb, at(18, 0)), env.digest.rescheduleDailyDigest(taskDb, at(18, 0))]);
    expect(env.notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });

  it('still merges repeated requests on the same connection', async () => {
    const env = load();
    const db = await dbWithSpending(env);
    await Promise.all([env.digest.rescheduleDailyDigest(db, at(18, 0)), env.digest.rescheduleDailyDigest(db, at(18, 0))]);
    expect(env.notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});

describe('syncDigestBackgroundTask', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('registers with the minimum interval the system allows', async () => {
    const env = load();
    expect(env.digest.BACKGROUND_INTERVAL_MINUTES).toBe(15);
    expect(await env.digest.syncDigestBackgroundTask(true)).toBe('on');
    expect(env.background.registerTaskAsync).toHaveBeenCalledWith('finora-daily-digest', { minimumInterval: 15 });
  });

  it('re-registers an existing task once per launch, so an older interval is replaced', async () => {
    const env = load();
    env.tasks.isTaskRegisteredAsync.mockResolvedValue(true);
    await env.digest.syncDigestBackgroundTask(true);
    await env.digest.syncDigestBackgroundTask(true);
    expect(env.background.unregisterTaskAsync).toHaveBeenCalledTimes(1);
    expect(env.background.registerTaskAsync).toHaveBeenCalledTimes(1);
  });

  it('reports unavailable when the system restricts background work', async () => {
    const env = load();
    env.background.getStatusAsync.mockResolvedValue(1);
    expect(await env.digest.syncDigestBackgroundTask(true)).toBe('unavailable');
    expect(env.background.registerTaskAsync).not.toHaveBeenCalled();
  });

  it('logs failures instead of throwing', async () => {
    const env = load();
    env.background.registerTaskAsync.mockRejectedValue(new Error('no BGTaskScheduler'));
    expect(await env.digest.syncDigestBackgroundTask(true)).toBe('unavailable');
    expect(console.warn).toHaveBeenCalled();
  });

  it('unregisters when the digest is turned off', async () => {
    const env = load();
    env.tasks.isTaskRegisteredAsync.mockResolvedValue(true);
    expect(await env.digest.syncDigestBackgroundTask(false)).toBe('off');
    expect(env.background.unregisterTaskAsync).toHaveBeenCalledWith('finora-daily-digest');
  });
});

