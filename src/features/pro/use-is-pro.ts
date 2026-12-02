/**
 * Whether paid subscriptions exist yet. Until billing (RevenueCat + a Google
 * Play subscription product) is added, every feature is free for everyone and
 * the app says so instead of mentioning Pro.
 */
export const BILLING_ENABLED = false;

/** Pro entitlement. Always true while BILLING_ENABLED is false. */
export function useIsPro(): boolean {
  return !BILLING_ENABLED;
}
