import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { CardsSection } from '@/features/credit-health/cards-section';
import { CibilSection } from '@/features/credit-health/cibil-section';
import { loadCreditHealth } from '@/features/credit-health/credit-health-data';
import { EmiSection } from '@/features/credit-health/emi-section';
import { MinDueSection } from '@/features/credit-health/min-due-section';
import { useLiveQuery } from '@/lib/use-live-query';
import { Screen, Segmented, Skeleton, Text } from '@/ui/primitives';
import { space } from '@/ui/theme';

type Tab = 'cards' | 'mindue' | 'emi' | 'score';

export default function CreditHealthScreen() {
  const [tab, setTab] = useState<Tab>('cards');
  const { data, error } = useLiveQuery(loadCreditHealth, []);

  return (
    <Screen edges={[]} contentStyle={styles.content}>
      <Stack.Screen options={{ title: 'Credit health' }} />
      <Segmented
        options={[
          { value: 'cards', label: 'Cards' },
          { value: 'mindue', label: 'Min due' },
          { value: 'emi', label: 'EMI' },
          { value: 'score', label: 'CIBIL' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {error && <Text tone="expense">Could not load your cards: {error.message}</Text>}
      {!data && !error && <Skeleton height={120} />}
      {data && tab === 'cards' && <CardsSection cards={data.cards} />}
      {data && tab === 'mindue' && <MinDueSection cards={data.cards} />}
      {data && tab === 'emi' && <EmiSection income={data.income} />}
      {data && tab === 'score' && <CibilSection scores={data.scores} reminderOn={data.reminderOn} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.md },
});
