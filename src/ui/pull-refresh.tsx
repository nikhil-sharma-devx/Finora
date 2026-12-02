import { useCallback, useState } from 'react';
import { RefreshControl } from 'react-native';

import { emitLocalChange } from '@/db/changes';
import { useSync } from '@/sync/sync-provider';

import { useTheme } from './theme';
import { useToast } from './toast';

/**
 * Pull-to-refresh for any scrolling screen: syncs with the cloud, shows the spinner until it is done, makes
 * every screen reload its data, then shows a short "Refreshed" popup at the top. Signed out (or without sync)
 * it simply reloads what is on the phone. If the cloud cannot be reached it says so and keeps the saved data.
 */
export function usePullRefresh() {
  const t = useTheme();
  const toast = useToast();
  const { state, syncAndWait } = useSync();
  const [refreshing, setRefreshing] = useState(false);
  const syncs = state !== 'off';

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const ok = syncs ? await syncAndWait() : true;
      // Reloads every screen's data, so what is shown is exactly what is stored now.
      emitLocalChange();
      toast(
        ok
          ? { message: syncs ? 'Refreshed · synced with cloud' : 'Refreshed', tone: 'success', position: 'top' }
          : { message: 'Could not reach the cloud. Showing what is saved on this phone.', tone: 'error', position: 'top' },
      );
    } finally {
      setRefreshing(false);
    }
  }, [syncs, syncAndWait, toast]);

  return <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.primary} colors={[t.primary]} progressBackgroundColor={t.surface} />;
}
