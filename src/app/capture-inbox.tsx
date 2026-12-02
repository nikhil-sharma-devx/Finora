/**
 * "To confirm": payments read from bank and UPI app notifications. Nothing
 * here is a transaction yet. Add opens the transaction form filled in (the
 * capture is marked added once that form is saved); Ignore hides it, with undo.
 */
import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ScrollView, StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { loadCategoryRules } from '@/db/planning-repository';
import { listCategories } from '@/db/repository';
import { formatDay, todayIso } from '@/domain/dates';
import { captureDate, captureTitle, paymentDraft, sourceLabel, suggestedCategory } from '@/features/capture/capture-draft';
import { listPendingCaptures, markCaptureIgnored, restoreCapture, type Capture } from '@/features/capture/captures-repository';
import { useCapturePermission } from '@/features/capture/use-capture-permission';
import { useSettings } from '@/features/settings/settings-context';
import { encodeDrafts } from '@/features/voice/drafts';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon } from '@/ui/icon';
import { MAX_CONTENT_WIDTH } from '@/ui/layout';
import { Button, Card, EmptyState, ListRow, Money, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

function timeLabel(postedAt: string): string {
  const date = new Date(postedAt);
  const day = captureDate(postedAt);
  const time = `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'am' : 'pm'}`;
  return day === todayIso() ? `Today, ${time}` : `${formatDay(day)}, ${time}`;
}

export default function CaptureInboxScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const permission = useCapturePermission();
  const { data } = useLiveQuery(async (db) => {
    const [captures, categories, accounts, rules] = await Promise.all([
      listPendingCaptures(db),
      listCategories(db, { includeArchived: false }),
      listAccounts(db, todayIso()),
      loadCategoryRules(db),
    ]);
    return { captures, categoriesById: new Map(categories.map((c) => [c.id, c])), accounts, rules };
  }, []);

  function add(capture: Capture) {
    if (!data) return;
    const draft = paymentDraft(capture, { rules: data.rules, accounts: data.accounts, occurredOn: captureDate(capture.postedAt) });
    router.push({ pathname: '/transaction', params: { drafts: encodeDrafts([draft]), captureId: capture.id } });
  }

  async function ignore(capture: Capture) {
    await markCaptureIgnored(db, capture.id);
    toast({ message: 'Ignored', action: { label: 'Undo', onPress: () => void restoreCapture(db, capture.id) } });
  }

  return (
    <View style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: 'To confirm' }} />
      <ScrollView contentContainerStyle={styles.content}>
        {!permission.available ? (
          <Card>
            <Text variant="bodyStrong">Auto-capture works on Android</Text>
            <Text tone="muted">It needs the latest version of Finora from the Play Store.</Text>
          </Card>
        ) : !permission.granted ? (
          <Card style={styles.gap}>
            <View style={styles.cardTitle}>
              <Icon name="shield-check" size={20} color={t.primary} />
              <Text variant="bodyStrong" style={styles.flex}>
                Catch every UPI and card payment
              </Text>
            </View>
            <Text tone="muted">
              Turn on notification access and Finora will read payment alerts from your bank, SMS and UPI apps, and list each one here
              for you to add with a tap.
            </Text>
            <Text variant="caption" tone="muted">
              Read on this phone only and never uploaded. Only payment apps are read, and nothing is saved until you tap Add.
            </Text>
            <Button title="Turn on notification access" icon="bell-ring" size="md" onPress={permission.openSettings} />
          </Card>
        ) : null}

        {!data ? (
          <View style={styles.gap}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={112} radius={radius.lg} />
            ))}
          </View>
        ) : data.captures.length === 0 ? (
          <EmptyState
            icon="circle-check"
            title="All caught up"
            message={
              permission.granted
                ? 'New payments from your bank and UPI apps will show up here for you to confirm.'
                : 'Payments will show up here once notification access is on.'
            }
          />
        ) : (
          <>
            <Text variant="caption" tone="muted">
              Check each payment, then add it or ignore it. Requests, failed payments and offers are skipped.
            </Text>
            {data.captures.map((capture) => {
              const categoryId = suggestedCategory(data.rules, capture);
              const category = data.categoriesById.get(categoryId);
              const subtitle = [timeLabel(capture.postedAt), sourceLabel(capture.source), category?.name].filter(Boolean).join(' · ');
              return (
                <Card key={capture.id} style={styles.gap}>
                  <ListRow
                    left={<CategoryBadge category={category} />}
                    title={captureTitle(capture)}
                    subtitle={subtitle}
                    right={<Money minor={capture.amountMinor} currency={currency} kind={capture.kind} />}
                  />
                  {capture.upiId && capture.payee ? (
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {capture.upiId}
                    </Text>
                  ) : null}
                  <View style={styles.actions}>
                    <Button title="Ignore" variant="secondary" size="md" onPress={() => void ignore(capture)} style={styles.flex} />
                    <Button title="Add" icon="plus" size="md" onPress={() => add(capture)} style={styles.flex} />
                  </View>
                </Card>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  gap: { gap: space.md },
  cardTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  actions: { flexDirection: 'row', gap: space.md },
});
