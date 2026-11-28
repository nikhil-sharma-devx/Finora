import type { ComponentType } from 'react';

import { useIsPro } from '@/features/pro/use-is-pro';
import { Card, EmptyState, Screen } from '@/ui/primitives';

/** Shown in place of a Pro feature for free users. Billing adds the upgrade button here. */
export function ProLock({ feature }: { feature: string }) {
  return (
    <Card>
      <EmptyState icon="sparkles" title={`${feature} is part of Finora Pro`} message="Upgrade to Finora Pro to unlock it." />
    </Card>
  );
}

/**
 * Wraps a whole Pro-only screen. Free users see the lock instead, and the
 * screen's own hooks never run for them. While BILLING_ENABLED is false
 * everyone is Pro, so this renders the screen unchanged.
 */
export function withPro<P extends object>(Inner: ComponentType<P>, feature: string): ComponentType<P> {
  function ProScreen(props: P) {
    const isPro = useIsPro();
    if (!isPro) {
      return (
        <Screen edges={[]}>
          <ProLock feature={feature} />
        </Screen>
      );
    }
    return <Inner {...props} />;
  }
  ProScreen.displayName = `withPro(${Inner.displayName ?? Inner.name ?? 'Screen'})`;
  return ProScreen;
}