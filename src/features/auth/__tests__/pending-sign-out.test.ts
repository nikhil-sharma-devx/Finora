import AsyncStorage from '@react-native-async-storage/async-storage';

import { emitLocalChange } from '@/db/changes';

import { finishPendingSignOut, forgetSessionOnThisPhone, readStoredSession, savePendingSignOut } from '../pending-sign-out';
import { deliverOutbox, hasOutbox } from '../sign-out-outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn() }));
jest.mock('../sign-out-outbox', () => ({
  deliverOutbox: jest.fn(async () => false),
  hasOutbox: jest.fn(() => false),
  pruneOutboxes: jest.fn(async () => {}),
}));

const mockIsolated = {
  refreshSession: jest.fn(),
  signOut: jest.fn(),
  deleteEq2: jest.fn(),
};
const mockMain = { signOut: jest.fn(async () => ({ error: null })), stopAutoRefresh: jest.fn(), startAutoRefresh: jest.fn() };
let mockCurrentUserId: string | null = null;

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      storageKey: 'sb-test-auth-token',
      getSession: async () => ({ data: { session: mockCurrentUserId ? { user: { id: mockCurrentUserId } } : null } }),
      signOut: (...args: unknown[]) => mockMain.signOut(...(args as [])),
      stopAutoRefresh: () => mockMain.stopAutoRefresh(),
      startAutoRefresh: () => mockMain.startAutoRefresh(),
    },
  },
  createIsolatedClient: () => ({
    auth: { refreshSession: mockIsolated.refreshSession, signOut: mockIsolated.signOut },
    from: () => ({ delete: () => ({ eq: () => ({ eq: mockIsolated.deleteEq2 }) }) }),
  }),
}));

const KEY = 'finora.pending_sign_out';
const offline = { name: 'AuthRetryableFetchError', message: 'Network request failed', status: 0 };
const records = async () => JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, { refreshToken: string }>;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockCurrentUserId = null;
  mockIsolated.refreshSession.mockResolvedValue({ data: { session: { access_token: 'a', refresh_token: 'rt-new' } }, error: null });
  mockIsolated.signOut.mockResolvedValue({ error: null });
  mockIsolated.deleteEq2.mockResolvedValue({ error: null });
  jest.mocked(deliverOutbox).mockResolvedValue(false);
  jest.mocked(hasOutbox).mockReturnValue(false);
  await savePendingSignOut({ userId: 'user-a', refreshToken: 'rt' }, 'device-1');
});

it('reads the stored session even without a usable access token', async () => {
  await AsyncStorage.setItem('sb-test-auth-token', JSON.stringify({ refresh_token: 'rt2', user: { id: 'u' }, expires_at: 0 }));
  expect(await readStoredSession()).toEqual({ userId: 'u', refreshToken: 'rt2' });
});

it('forgets the session on this phone only, without asking the server', async () => {
  await AsyncStorage.setItem('sb-test-auth-token', JSON.stringify({ refresh_token: 'rt2', user: { id: 'u' } }));
  expect(await forgetSessionOnThisPhone()).toEqual({ userId: 'u', refreshToken: 'rt2' });
  expect(await AsyncStorage.getItem('sb-test-auth-token')).toBeNull();
  expect(mockMain.stopAutoRefresh).toHaveBeenCalled();
});

it('keeps the record while still offline', async () => {
  mockIsolated.refreshSession.mockResolvedValue({ data: { session: null }, error: offline });
  await finishPendingSignOut();
  expect(await records()).toHaveProperty('user-a');
  expect(deliverOutbox).not.toHaveBeenCalled();
  expect(mockIsolated.signOut).not.toHaveBeenCalled();
});

it('uploads the outbox, stops the push summary and ends the old session once online', async () => {
  jest.mocked(deliverOutbox).mockResolvedValue(true);
  await finishPendingSignOut();
  expect(mockIsolated.refreshSession).toHaveBeenCalledWith({ refresh_token: 'rt' });
  expect(deliverOutbox).toHaveBeenCalledWith(expect.anything(), 'user-a', undefined);
  expect(mockIsolated.deleteEq2).toHaveBeenCalledWith('device_id', 'device-1');
  expect(mockIsolated.signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(await AsyncStorage.getItem(KEY)).toBeNull();
});

it('keeps the record with the rotated token when the upload fails', async () => {
  jest.mocked(deliverOutbox).mockRejectedValue(new Error('Network request failed'));
  await finishPendingSignOut();
  expect((await records())['user-a'].refreshToken).toBe('rt-new');
  expect(mockIsolated.signOut).not.toHaveBeenCalled();
});

it('keeps the push registration and refreshes the data when the same account signed in again', async () => {
  mockCurrentUserId = 'user-a';
  jest.mocked(deliverOutbox).mockResolvedValue(true);
  await finishPendingSignOut();
  expect(mockIsolated.deleteEq2).not.toHaveBeenCalled();
  expect(mockIsolated.signOut).toHaveBeenCalled();
  expect(emitLocalChange).toHaveBeenCalled();
});

it('delivers with the current session when the old one was rejected but the account is signed in again', async () => {
  mockIsolated.refreshSession.mockResolvedValue({ data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } });
  mockCurrentUserId = 'user-a';
  jest.mocked(hasOutbox).mockReturnValue(true);
  jest.mocked(deliverOutbox).mockResolvedValue(true);
  await finishPendingSignOut();
  expect(await AsyncStorage.getItem(KEY)).toBeNull();
  expect(deliverOutbox).toHaveBeenCalledTimes(1); // with the main client
  expect(emitLocalChange).toHaveBeenCalled();
});

it('drops the record but keeps the outbox when the old session was rejected', async () => {
  mockIsolated.refreshSession.mockResolvedValue({ data: { session: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } });
  await finishPendingSignOut();
  expect(await AsyncStorage.getItem(KEY)).toBeNull();
  expect(deliverOutbox).not.toHaveBeenCalled();
});

it('handles two accounts signed out offline on the same phone', async () => {
  await savePendingSignOut({ userId: 'user-b', refreshToken: 'rtb' }, 'device-1');
  await finishPendingSignOut();
  expect(mockIsolated.refreshSession).toHaveBeenCalledTimes(2);
  expect(await AsyncStorage.getItem(KEY)).toBeNull();
});

it('reads a record saved by 1.3.0 (single sign-out)', async () => {
  await AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'old', refreshToken: 'r', deviceId: 'd' }));
  await finishPendingSignOut();
  expect(mockIsolated.refreshSession).toHaveBeenCalledWith({ refresh_token: 'r' });
});

it('retries later if the connection drops halfway', async () => {
  mockIsolated.signOut.mockResolvedValue({ error: offline });
  await finishPendingSignOut();
  expect(await records()).toHaveProperty('user-a');
});
