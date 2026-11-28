import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { getCategoryBuckets } from '@/db/insights-repository';
import { countCategoryUsage, listCategories } from '@/db/repository';
import { BUCKET_LABEL, bucketFor } from '@/domain/buckets';
import type { CategoryKind } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, ListRow, Screen, Segmented, Skeleton, Text } from '@/ui/primitives';
import { radius, space } from '@/ui/theme';

export default function CategoriesScreen() {
  const [kind, setKind] = useState<CategoryKind>('expense');
  const { data } = useLiveQuery(async (db) => {
    const [categories, usage, buckets] = await Promise.all([listCategories(db), countCategoryUsage(db), getCategoryBuckets(db)]);
    return { categories, usage, buckets };
  }, []);

  const shown = data?.categories.filter((c) => c.kind === kind) ?? [];

  return (
    <Screen edges={[]}>
      <Segmented
        options={[
          { value: 'expense', label: 'Spending' },
          { value: 'income', label: 'Income' },
        ]}
        value={kind}
        onChange={setKind}
      />
      {!data ? (
        <Skeleton height={300} radius={radius.lg} />
      ) : (
        <Card padded={false} style={styles.list}>
          {shown.map((c, i) => {
            const count = data.usage.get(c.id) ?? 0;
            return (
              <View key={c.id}>
                {i > 0 && <Divider inset={52} />}
                <ListRow
                  left={<CategoryBadge category={c} />}
                  title={c.name}
                  subtitle={`${kind === 'expense' ? `${BUCKET_LABEL[bucketFor(c.id, data.buckets)]} · ` : ''}${count === 0 ? 'Not used yet' : `${count} transaction${count === 1 ? '' : 's'}`}`}
                  chevron
                  onPress={() => router.push({ pathname: '/category-form', params: { id: c.id } })}
                />
              </View>
            );
          })}
        </Card>
      )}
      <Button title={`New ${kind === 'expense' ? 'spending' : 'income'} category`} icon="plus" onPress={() => router.push({ pathname: '/category-form', params: { kind } })} />
      <Text variant="caption" tone="subtle" center>
        Hiding a category keeps its past transactions; it just won&apos;t appear when you add new ones.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: space.lg, gap: 0 },
});
