// Regression: a sync that failed while offline was never retried, so the app showed "Sync failed"
// after coming back online until the user tapped retry. Failed syncs now retry on a growing delay.
import { retryDelayMs } from '../sync-provider';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/features/pro/use-is-pro', () => ({ useIsPro: () => true }));

describe('retryDelayMs', () => {
  it('backs off after each failure in a row and then stays at five minutes', () => {
    expect([1, 2, 3, 4, 5, 20].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000, 300_000, 300_000, 300_000]);
  });

  it('treats a count below one as the first failure', () => {
    expect(retryDelayMs(0)).toBe(30_000);
  });
});
