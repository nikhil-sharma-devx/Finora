import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { SectionList, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountBadge, CategoryBadge, TransactionRow } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { runQuery } from '@/db/query-repository';
import { listCategories, searchTransactions } from '@/db/repository';
import { accountLabel } from '@/domain/accounts';
import { currentPeriod, formatDay, formatPeriod, periodRange, shiftMonth, todayIso } from '@/domain/dates';
import { extractTags } from '@/domain/merchant';
import { MAX_QUESTION_LENGTH } from '@/domain/nl-query';
import type { Transaction, TxKind } from '@/domain/types';
import { AnswerCard } from '@/features/ask/answer-card';
import { buildAssistantContext } from '@/features/ask/assistant-context';
import { useAsk } from '@/features/ask/use-ask';
import { useSettings } from '@/features/settings/settings-context';
import { VoiceButton } from '@/features/voice/voice-button';
import { useFormatMoney } from '@/features/privacy/privacy';
import { PrivacyToggle } from '@/features/privacy/privacy-toggle';
import { CalendarView } from '@/features/activity/calendar-view';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon } from '@/ui/icon';
import { Button, Chip, Divider, EmptyState, Fab, IconButton, ListRow, Skeleton, Text, Segmented } from '@/ui/primitives';
import { usePullRefresh } from '@/ui/pull-refresh';
import { Sheet } from '@/ui/sheet';
import { radius, space, TAB_BAR_INSET, useTheme } from '@/ui/theme';

interface DaySection {
  title: string;
  netMinor: number;
  data: Transaction[];
}

/** Section title used for "biggest first" answers, which are not grouped by day. */
const LARGEST_FIRST = 'largest';
/** Lookup used while the screen's own data is still loading (answer rows can arrive first). */
const EMPTY_MAP = new Map<string, never>();

const ASK_SUGGESTIONS = [
  'How much did I spend this month?',
  'Biggest expenses last month',
  'Food this week',
  'Spending by category this year',
  'Expenses over 2,000 in the last 30 days',
];

function groupByDay(transactions: readonly Transaction[]): DaySection[] {
  const sections: DaySection[] = [];
  for (const t of transactions) {
    let section = sections.at(-1);
    if (!section || section.title !== t.occurredOn) {
      section = { title: t.occurredOn, netMinor: 0, data: [] };
      sections.push(section);
    }
    section.data.push(t);
    if (t.kind !== 'transfer') section.netMinor += t.kind === 'income' ? t.amountMinor : -t.amountMinor;
  }
  return sections;
}

const KINDS: { value: TxKind | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfers' },
];

export default function ActivityScreen() {
  const formatMinor = useFormatMoney();
  const t = useTheme();
  const pullRefresh = usePullRefresh();
  const params = useLocalSearchParams<{ categoryId?: string; q?: string }>();
  const { currency } = useSettings();
  const [month, setMonth] = useState(currentPeriod);
  /** List of transactions, or a calendar with day / week / month summaries. */
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [text, setText] = useState(params.q ?? '');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<TxKind | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(params.categoryId ?? null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** "Ask" mode: the search box takes a question and shows an answer instead of a month list. */
  const [askMode, setAskMode] = useState(false);
  const [askText, setAskText] = useState('');

  // Opening Activity from a category on Home filters to it (adjusting state when the route param changes).
  const [seenParam, setSeenParam] = useState(params.categoryId);
  if (params.categoryId !== seenParam) {
    setSeenParam(params.categoryId);
    if (params.categoryId) setCategoryId(params.categoryId);
  }
  // ...and a tag tapped in Reports opens Activity searching for it.
  const [seenQuery, setSeenQuery] = useState(params.q);
  if (params.q !== seenQuery) {
    setSeenQuery(params.q);
    if (params.q) setText(params.q);
  }

  // Search as you type, without querying on every keystroke.
  useEffect(() => {
    const id = setTimeout(() => setQuery(text), 250);
    return () => clearTimeout(id);
  }, [text]);

  const searching = query.trim() !== '';
  const calendar = view === 'calendar' && !searching && !askMode;
  const { data } = useLiveQuery(
    async (db) => {
      const range = searching ? {} : periodRange(month);
      const [transactions, categories, accounts] = await Promise.all([
        searchTransactions(db, { text: query, kind, accountId, categoryId, ...range }),
        listCategories(db, { includeArchived: true }),
        listAccounts(db, todayIso()),
      ]);
      return {
        transactions,
        categories,
        accounts,
        categoriesById: new Map(categories.map((c) => [c.id, c])),
        accountsById: new Map(accounts.map((a) => [a.id, a])),
      };
    },
    [month, query, kind, accountId, categoryId],
  );

  const askContext = useMemo(
    () =>
      data
        ? {
            today: todayIso(),
            categories: data.categories,
            accounts: data.accounts.map((a) => ({ id: a.id, name: a.name })),
            assistant: buildAssistantContext(todayIso(), currency, data.categories, data.accounts),
          }
        : null,
    [currency, data],
  );
  const { state: askState, ask, clear: clearAsk, gateElement } = useAsk(askContext);
  const askFilter = askState.filter;
  const askFilterKey = askFilter ? JSON.stringify(askFilter) : '';
  const { data: answer } = useLiveQuery(async (db) => (askFilter ? runQuery(db, askFilter) : null), [askFilterKey]);
  const answerFresh = askMode && askFilter && !askState.thinking ? (answer ?? undefined) : undefined;
  const largestFirst = askFilter?.aggregate === 'top';

  function toggleAsk() {
    setAskMode((on) => !on);
    setAskText('');
    clearAsk();
  }

  function submitAsk(question: string) {
    setAskText(question);
    void ask(question);
  }

  const daySections = useMemo(() => groupByDay(data?.transactions ?? []), [data]);
  const sections = useMemo<DaySection[]>(() => {
    if (!askMode) return daySections;
    if (!answerFresh || answerFresh.rows.length === 0) return [];
    if (largestFirst) return [{ title: LARGEST_FIRST, netMinor: 0, data: answerFresh.rows }];
    return groupByDay(answerFresh.rows);
  }, [answerFresh, askMode, largestFirst, daySections]);
  // The most used #tags among what's shown, as one-tap filters.
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of data?.transactions ?? []) for (const tag of extractTags(tx.note)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([tag]) => tag);
  }, [data]);
  const activeFilters = (accountId ? 1 : 0) + (categoryId ? 1 : 0);
  const spent = (data?.transactions ?? []).filter((x) => x.kind === 'expense').reduce((s, x) => s + x.amountMinor, 0);
  const earned = (data?.transactions ?? []).filter((x) => x.kind === 'income').reduce((s, x) => s + x.amountMinor, 0);
  const filteredCategory = categoryId ? data?.categoriesById.get(categoryId) : undefined;
  const filteredAccount = accountId ? data?.accountsById.get(accountId) : undefined;

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.titleRow}>
        <Text variant="title" style={styles.flex}>
          Activity
        </Text>
        <View style={styles.titleActions}>
          <PrivacyToggle />
          <VoiceButton label="Add by voice" onPress={() => router.push({ pathname: '/transaction', params: { voice: '1' } })} />
          <IconButton icon="file-up" label="Import a statement" onPress={() => router.push('/import')} />
        </View>
      </View>

      <View style={[styles.search, { backgroundColor: t.surface, borderColor: askMode ? t.primary : t.border }]}>
        <Icon name={askMode ? 'sparkles' : 'search'} size={18} color={askMode ? t.primary : t.textSubtle} />
        {askMode ? (
          <TextInput
            key="ask"
            value={askText}
            onChangeText={setAskText}
            onSubmitEditing={() => submitAsk(askText)}
            placeholder="Ask, e.g. food spending last month"
            placeholderTextColor={t.textSubtle}
            style={[styles.searchInput, { color: t.text }]}
            returnKeyType="search"
            maxLength={MAX_QUESTION_LENGTH}
            autoFocus
            accessibilityLabel="Ask about your transactions"
          />
        ) : (
          <TextInput
            key="search"
            value={text}
            onChangeText={setText}
            placeholder="Search notes and categories"
            placeholderTextColor={t.textSubtle}
            style={[styles.searchInput, { color: t.text }]}
            returnKeyType="search"
            accessibilityLabel="Search transactions"
          />
        )}
        {askMode
          ? askText.trim() !== '' && <IconButton icon="send" label="Ask" variant="plain" size={34} onPress={() => submitAsk(askText)} />
          : text !== '' && <IconButton icon="x" label="Clear search" variant="plain" size={32} onPress={() => setText('')} />}
        <IconButton
          icon="sparkles"
          label={askMode ? 'Back to search' : 'Ask a question'}
          variant={askMode ? 'primary' : 'plain'}
          size={34}
          onPress={toggleAsk}
        />
        {!askMode && (
          <IconButton
            icon="sliders-horizontal"
            label={`Filters${activeFilters ? `, ${activeFilters} active` : ''}`}
            variant={activeFilters ? 'primary' : 'plain'}
            size={34}
            onPress={() => setFiltersOpen(true)}
          />
        )}
      </View>

      {askMode && (
        <>
          {!askState.question ? (
            <View style={styles.suggestions}>
              <Text variant="caption" tone="muted">
                Ask in your own words. Answers are worked out on your phone.
              </Text>
              <View style={styles.chips}>
                {ASK_SUGGESTIONS.map((q) => (
                  <Chip key={q} label={q} icon="sparkles" selected={false} onPress={() => submitAsk(q)} />
                ))}
              </View>
            </View>
          ) : (
            data && (
              <AnswerCard ask={askState} result={answerFresh} categoriesById={data.categoriesById} accountsById={data.accountsById} currency={currency} />
            )
          )}
          {answerFresh && answerFresh.rows.length > 0 && (
            <Text variant="overline" tone="muted" style={styles.matchingTitle}>
              {largestFirst ? 'Largest first' : 'Matching transactions'}
            </Text>
          )}
        </>
      )}

      {!askMode && (
        <>
          <View style={styles.chips}>
            {KINDS.map((k) => (
              <Chip key={k.label} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />
            ))}
          </View>

          {tags.length > 0 && !searching && (
            <View style={styles.chips}>
              {tags.map((tag) => (
                <Chip key={tag} label={`#${tag}`} selected={false} onPress={() => setText(`#${tag}`)} />
              ))}
            </View>
          )}

          {(filteredCategory || filteredAccount) && (
            <View style={styles.chips}>
              {filteredCategory && (
                <Chip label={`${filteredCategory.name}  ✕`} icon={filteredCategory.icon} color={filteredCategory.color} selected onPress={() => setCategoryId(null)} />
              )}
              {filteredAccount && <Chip label={`${accountLabel(filteredAccount)}  ✕`} selected onPress={() => setAccountId(null)} />}
            </View>
          )}

          {!searching && (
            <Segmented
              options={[
                { value: 'list', label: 'List' },
                { value: 'calendar', label: 'Calendar' },
              ]}
              value={view}
              onChange={setView}
            />
          )}

          <View style={styles.monthRow}>
            {searching ? (
              <Text variant="label" tone="muted" style={styles.flex}>
                Results from all months
              </Text>
            ) : (
              <>
                <IconButton icon="chevron-left" label="Previous month" variant="plain" size={34} onPress={() => setMonth(shiftMonth(month, -1))} />
                <Text variant="headline" center style={styles.flex}>
                  {formatPeriod(month)}
                </Text>
                <IconButton icon="chevron-right" label="Next month" variant="plain" size={34} onPress={() => setMonth(shiftMonth(month, 1))} />
              </>
            )}
          </View>
          {calendar && data && (
            <CalendarView
              range={periodRange(month)}
              transactions={data.transactions}
              categories={data.categoriesById}
              accounts={data.accountsById}
              currency={currency}
              monthLabel={formatPeriod(month)}
            />
          )}
          {!calendar && data && data.transactions.length > 0 && (
            <View style={[styles.totals, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  Spent
                </Text>
                <Text variant="bodyStrong" tabular>
                  {formatMinor(spent, currency)}
                </Text>
              </View>
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  Earned
                </Text>
                <Text variant="bodyStrong" tone="income" tabular>
                  {formatMinor(earned, currency)}
                </Text>
              </View>
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  Transactions
                </Text>
                <Text variant="bodyStrong" tabular>
                  {data.transactions.length}
                </Text>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={[styles.flex, { backgroundColor: t.background }]}>
      <SectionList
        sections={calendar ? [] : sections}
        keyExtractor={(x) => x.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={pullRefresh}
        renderSectionHeader={({ section }) =>
          section.title === LARGEST_FIRST ? (
            <View style={styles.dayHeaderTight} />
          ) : (
          <View style={styles.dayHeader}>
            <Text variant="overline" tone="muted" style={styles.flex}>
              {section.title === todayIso() ? 'Today' : formatDay(section.title)}
            </Text>
            {section.netMinor !== 0 && (
              <Text variant="caption" tone="muted" tabular>
                {section.netMinor < 0 ? '−' : '+'}
                {formatMinor(Math.abs(section.netMinor), currency)}
              </Text>
            )}
          </View>
          )
        }
        renderItem={({ item, index }) => (
          <View style={[styles.item, { backgroundColor: t.surface, borderColor: t.border }, index === 0 && styles.itemFirst]}>
            {index > 0 && <Divider inset={52} />}
            <TransactionRow
              transaction={item}
              categories={data?.categoriesById ?? EMPTY_MAP}
              accounts={data?.accountsById ?? EMPTY_MAP}
              currency={currency}
              showDate={askMode && largestFirst}
              onPress={() => router.push({ pathname: '/transaction', params: { id: item.id } })}
            />
          </View>
        )}
        renderSectionFooter={() => <View style={[styles.sectionEnd, { backgroundColor: t.surface, borderColor: t.border }]} />}
        ListFooterComponent={
          askMode && answerFresh?.truncated ? (
            <Text variant="caption" tone="muted" center style={styles.footerNote}>
              Showing the latest {answerFresh.rows.length} of {answerFresh.count}. The answer above counts them all.
            </Text>
          ) : undefined
        }
        ListEmptyComponent={
          askMode || calendar ? undefined : !data ? (
            <View style={styles.skeletons}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} height={52} radius={radius.md} />
              ))}
            </View>
          ) : (
            <EmptyState
              icon={searching || activeFilters || kind ? 'search' : 'receipt'}
              title={searching || activeFilters || kind ? 'No matches' : 'No transactions'}
              message={searching || activeFilters || kind ? 'Try a different search or clear the filters.' : `Nothing was recorded in ${formatPeriod(month)}.`}
            />
          )
        }
      />
      <Fab label="Add transaction" onPress={() => router.push('/transaction')} />
      {gateElement}

      <Sheet visible={filtersOpen} title="Filters" onClose={() => setFiltersOpen(false)}>
        <Text variant="overline" tone="muted">
          Account
        </Text>
        <ListRow title="All accounts" right={accountId === null ? <Icon name="check" size={20} color={t.primary} /> : undefined} onPress={() => setAccountId(null)} />
        {data?.accounts.map((a) => (
          <ListRow
            key={a.id}
            title={accountLabel(a)}
            left={<AccountBadge account={a} size={32} />}
            right={accountId === a.id ? <Icon name="check" size={20} color={t.primary} /> : undefined}
            onPress={() => setAccountId(a.id)}
          />
        ))}
        <Text variant="overline" tone="muted" style={styles.sheetSection}>
          Category
        </Text>
        <ListRow title="All categories" right={categoryId === null ? <Icon name="check" size={20} color={t.primary} /> : undefined} onPress={() => setCategoryId(null)} />
        {data?.categories
          .filter((c) => !kind || kind === 'transfer' || c.kind === kind)
          .map((c) => (
            <ListRow
              key={c.id}
              title={c.name}
              left={<CategoryBadge category={c} size={32} />}
              right={categoryId === c.id ? <Icon name="check" size={20} color={t.primary} /> : undefined}
              onPress={() => setCategoryId(c.id)}
            />
          ))}
        <Button title="Show results" onPress={() => setFiltersOpen(false)} style={styles.sheetSection} />
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, paddingBottom: TAB_BAR_INSET + space.huge * 2 },
  headerBlock: { gap: space.md, paddingTop: space.sm, paddingBottom: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  suggestions: { gap: space.sm },
  matchingTitle: { marginTop: space.sm, marginBottom: -space.sm, paddingHorizontal: space.xs },
  dayHeaderTight: { height: space.md },
  footerNote: { paddingTop: space.lg },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.md, paddingLeft: space.md, paddingRight: space.xs, minHeight: 48 },
  searchInput: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 15, paddingVertical: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  monthRow: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  totals: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.md },
  dayHeader: { flexDirection: 'row', alignItems: 'center', paddingTop: space.lg, paddingBottom: space.sm, paddingHorizontal: space.xs },
  item: { paddingHorizontal: space.lg, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  itemFirst: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: space.xs },
  sectionEnd: {
    height: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
  },
  skeletons: { gap: space.md, paddingTop: space.lg },
  sheetSection: { marginTop: space.md },
});
