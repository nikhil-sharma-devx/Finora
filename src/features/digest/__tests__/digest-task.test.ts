// Regression: the background task opened the database by name and closed it afterwards. expo-sqlite
// shares connections by name, so that closed the app's own connection while it was running
// ("Access to closed resource" on every later query). The task must use a connection of its own.

const mockClose = jest.fn(async () => {});
const mockTasks: Record<string, () => Promise<unknown>> = {};

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn(async () => ({ closeAsync: mockClose })) }));
jest.mock('expo-background-task', () => ({ BackgroundTaskResult: { Success: 1, Failed: 2 } }));
jest.mock('expo-task-manager', () => ({
  isTaskDefined: jest.fn((name: string) => name in mockTasks),
  defineTask: jest.fn((name: string, fn: () => Promise<unknown>) => {
    mockTasks[name] = fn;
  }),
}));
jest.mock('@/db/migrations', () => ({ DATABASE_NAME: 'finora.db' }));
jest.mock('@/features/settings/period-setting', () => ({ loadPeriodStartDay: jest.fn(async () => {}) }));
jest.mock('../daily-digest', () => ({ DIGEST_TASK_NAME: 'finora-daily-digest', rescheduleDailyDigest: jest.fn(async () => {}) }));

describe('daily digest background task', () => {
  it('re-plans on a new connection and closes only that one', async () => {
    require('../digest-task'); // eslint-disable-line @typescript-eslint/no-require-imports -- registers the task as a side effect
    const { openDatabaseAsync } = jest.requireMock('expo-sqlite') as { openDatabaseAsync: jest.Mock };
    const { rescheduleDailyDigest } = jest.requireMock('../daily-digest') as { rescheduleDailyDigest: jest.Mock };

    expect(await mockTasks['finora-daily-digest']()).toBe(1);
    expect(openDatabaseAsync).toHaveBeenCalledWith('finora.db', expect.objectContaining({ useNewConnection: true }));
    expect(rescheduleDailyDigest).toHaveBeenCalledTimes(1);
    expect(mockClose).toHaveBeenCalledTimes(1);
  });
});
