/** The answer to a question: a headline figure, what was understood, and an optional breakdown. */
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { QueryResult } from '@/db/query-repository';
import { accountLabel } from '@/domain/accounts';
import { formatMonth } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import { describeFilter, formatDateRange, type QueryFilter } from '@/domain/nl-query';
import type { Account, Category } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { Icon } from '@/ui/icon';
import { Button, Card, Pill, ProgressBar, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import type { AskState } from './use-ask';

const KIND_WORD = { expense: 'spent', income: 'received', transfer: 'moved' } as const;

export function AnswerCard({
  ask,
  result,
  categoriesById,
  accountsById,
  currency,
}: {
  ask: AskState;
  result: QueryResult | undefined;
  categoriesById: ReadonlyMap<string, Category>;
  accountsById: ReadonlyMap<string, Account>;
  currency: CurrencyCode;
}) {
  const t = useTheme();
  const money = useFormatMoney();
  const fmt = (minor: number) => money(minor, currency);

  if (ask.thinking) {
    return (
      <Card style={styles.center}>
        <ActivityIndicator color={t.primary} />
        <Text tone="muted" center>
          Working out “{ask.question}”…
        </Text>
      </Card>
    );
  }

  if (!ask.filter) {
    return (
      <Card>
        <View style={styles.row}>
          <Icon name="circle-alert" size={18} color={t.warning} />
          <Text variant="bodyStrong" style={styles.flex}>
            Not sure what to look for
          </Text>
        </View>
        {ask.notice && <Text tone="muted">{ask.notice}</Text>}
        {ask.offerSignIn && <Button title="Sign in for AI answers" icon="sparkles" variant="secondary" size="md" onPress={() => router.push('/sign-in')} />}
      </Card>
    );
  }

  const filter = ask.filter;
  const labels = describeFilter(filter, {
    category: (id) => categoriesById.get(id)?.name,
    account: (id) => {
      const a = accountsById.get(id);
      return a ? accountLabel(a) : undefined;
    },
    money: fmt,
  });

  const { headline, caption } = summarise(filter, result, fmt);
  const groupLabel = (key: string | null): string => {
    if (filter.groupBy === 'month') return key ? formatMonth(key) : '—';
    if (filter.groupBy === 'category') return (key && categoriesById.get(key)?.name) || 'Uncategorised';
    const account = key ? accountsById.get(key) : undefined;
    return account ? accountLabel(account) : 'No account';
  };
  const biggestGroup = Math.max(1, ...(result?.groups.map((g) => g.totalMinor) ?? [1]));

  return (
    <Card>
      <View style={styles.row}>
        <Text variant="overline" tone="muted" style={styles.flex}>
          Answer
        </Text>
        <Pill label={ask.source === 'ai' ? 'AI' : 'On device'} tone={ask.source === 'ai' ? 'success' : 'neutral'} />
      </View>
      {result ? (
        <View style={styles.headline}>
          <Text variant="display" tabular numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">
            {headline}
          </Text>
          <Text tone="muted">{caption}</Text>
        </View>
      ) : (
        <ActivityIndicator color={t.primary} style={styles.loading} />
      )}

      {labels.length > 0 && (
        <View style={styles.labels} accessibilityLabel={`Understood as: ${labels.join(', ')}`}>
          {labels.map((label) => (
            <Pill key={label} label={label} tone="neutral" />
          ))}
        </View>
      )}

      {result && result.groups.length > 0 && (
        <View style={styles.groups}>
          {result.groups.map((g) => (
            <View key={g.key ?? 'none'} style={styles.group}>
              <View style={styles.row}>
                <Text variant="label" style={styles.flex} numberOfLines={1}>
                  {groupLabel(g.key)}
                </Text>
                <Text variant="label" tabular>
                  {fmt(g.totalMinor)}
                </Text>
              </View>
              <ProgressBar value={g.totalMinor / biggestGroup} />
            </View>
          ))}
        </View>
      )}

      {ask.notice && (
        <View style={styles.row}>
          <Icon name="info" size={15} color={t.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            {ask.notice}
          </Text>
        </View>
      )}
      {ask.offerSignIn && <Button title="Sign in for AI answers" icon="sparkles" variant="ghost" size="md" onPress={() => router.push('/sign-in')} />}
    </Card>
  );
}

function summarise(filter: QueryFilter, result: QueryResult | undefined, fmt: (minor: number) => string): { headline: string; caption: string } {
  if (!result) return { headline: '', caption: '' };
  const n = result.count;
  const txCount = `${n} transaction${n === 1 ? '' : 's'}`;
  const range = formatDateRange(filter.dateFrom, filter.dateTo);
  const when = range ? ` · ${range}` : '';
  const verb = filter.kind ? KIND_WORD[filter.kind] : null;
  if (n === 0) return { headline: 'Nothing found', caption: `No matching transactions${when}` };
  switch (filter.aggregate) {
    case 'sum':
      return { headline: fmt(result.totalMinor), caption: `${verb ? `${capitalise(verb)} in ` : 'Across '}${txCount}${when}` };
    case 'avg':
      return { headline: fmt(result.avgMinor), caption: `Average of ${txCount}${when}` };
    case 'count':
      return { headline: String(n), caption: `${n === 1 ? 'Transaction' : 'Transactions'}${verb ? ` · ${fmt(result.totalMinor)} ${verb}` : ''}${when}` };
    case 'top':
      return { headline: fmt(result.maxMinor), caption: `Largest of ${txCount}${when}` };
    default:
      if (filter.kind && filter.kind !== 'transfer') return { headline: fmt(result.totalMinor), caption: `${capitalise(verb!)} in ${txCount}${when}` };
      return {
        headline: txCount,
        caption: [result.expenseMinor ? `${fmt(result.expenseMinor)} spent` : null, result.incomeMinor ? `${fmt(result.incomeMinor)} received` : null, range]
          .filter(Boolean)
          .join(' · '),
      };
  }
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headline: { gap: space.xs },
  loading: { alignSelf: 'flex-start' },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  groups: { gap: space.md, paddingTop: space.xs },
  group: { gap: space.xs + 2 },
});
