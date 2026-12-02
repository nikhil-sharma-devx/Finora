import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { useLiveQuery } from '@/lib/use-live-query';
import { GrowTab } from '@/features/wealth/grow-tab';
import { PlanTab } from '@/features/wealth/plan-tab';
import { SafetyTab } from '@/features/wealth/safety-tab';
import { loadWealth } from '@/features/wealth/wealth-data';
import { Screen, Segmented, Skeleton, Text } from '@/ui/primitives';
import { space } from '@/ui/theme';

type Tab = 'safety' | 'grow' | 'plan';

export default function WealthScreen() {
  const [tab, setTab] = useState<Tab>('safety');
  const { data, error, reload } = useLiveQuery(loadWealth, []);

  return (
    <Screen edges={[]} contentStyle={styles.content}>
      <Stack.Screen options={{ title: 'Wealth starter' }} />
      <Segmented
        options={[
          { value: 'safety', label: 'Safety net' },
          { value: 'grow', label: 'Grow' },
          { value: 'plan', label: 'Plan' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {error && <Text tone="expense">Could not load your data: {error.message}</Text>}
      {!data && !error && <Skeleton height={120} />}
      {data && tab === 'safety' && <SafetyTab data={data} onChanged={reload} />}
      {data && tab === 'grow' && <GrowTab data={data} onChanged={reload} />}
      {data && tab === 'plan' && <PlanTab data={data} onChanged={reload} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.md },
});
