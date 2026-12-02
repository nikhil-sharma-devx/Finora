/**
 * Quick-add templates. Without params: the list (tap to edit, ⚡ to add now,
 * reorder). With `edit=<id>` or `edit=new`: the editor, pushed as its own
 * screen so the back gesture works as expected.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect, CategoryBadge, CategoryPicker, TRANSFER_BADGE_COLOR } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { listCategories } from '@/db/repository';
import {
  deleteTemplate,
  getTemplate,
  listTemplates,
  moveTemplate,
  restoreTemplate,
  saveTemplate,
  TEMPLATE_NAME_MAX,
  type Template,
} from '@/db/templates-repository';
import { accountLabel } from '@/domain/accounts';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account, Category, TxKind } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { compactMoney, useQuickLog } from '@/features/templates/use-quick-log';
import { encodeDrafts } from '@/features/voice/drafts';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconBadge, IconButton, ListRow, Segmented, Skeleton, Text, TextField } from '@/ui/primitives';
import { MAX_CONTENT_WIDTH } from '@/ui/layout';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function TemplatesScreen() {
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  return edit ? <TemplateEditorScreen editId={edit === 'new' ? null : edit} /> : <TemplateListScreen />;
}

// ---------------------------------------------------------------- list

function TemplateListScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const money = useFormatMoney();
  const quickLog = useQuickLog();
  const { currency } = useSettings();
  const [reordering, setReordering] = useState(false);
  const { data } = useLiveQuery(async (db) => {
    const [templates, categories, accounts] = await Promise.all([
      listTemplates(db),
      listCategories(db, { includeArchived: true }),
      listAccounts(db, todayIso()),
    ]);
    return {
      templates,
      categoriesById: new Map(categories.map((c) => [c.id, c])),
      accountsById: new Map(accounts.map((a) => [a.id, a])),
    };
  }, []);

  const openEditor = (id: string) => router.push({ pathname: '/templates', params: { edit: id } });
  const canReorder = (data?.templates.length ?? 0) > 1;

  function subtitle(template: Template): string {
    const account = (id: string | null) => {
      const a = id ? data?.accountsById.get(id) : undefined;
      return a ? accountLabel(a) : null;
    };
    const amount = template.amountMinor === null ? 'Asks for amount' : compactMoney(money(template.amountMinor, currency));
    const detail =
      template.kind === 'transfer'
        ? `${account(template.accountId) ?? 'Outside Finora'} → ${account(template.toAccountId) ?? 'Outside Finora'}`
        : [template.categoryId ? data?.categoriesById.get(template.categoryId)?.name : null, account(template.accountId)].filter(Boolean).join(' · ');
    return [amount, detail].filter(Boolean).join(' · ');
  }

  return (
    <View style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen
        options={{
          title: 'Templates',
          headerRight: canReorder
            ? () => (
                <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setReordering((r) => !r)}>
                  <Text variant="bodyStrong" tone="primary">
                    {reordering ? 'Done' : 'Reorder'}
                  </Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {!data ? (
          <View style={styles.gap}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={56} radius={radius.md} />
            ))}
          </View>
        ) : data.templates.length === 0 ? (
          <EmptyState
            icon="zap"
            title="No templates yet"
            message="Save things you log often, like “Chai ₹20” or “Metro ₹40”, and add them with one tap from the new transaction screen."
            action="Create a template"
            onAction={() => openEditor('new')}
          />
        ) : (
          <>
            <Text variant="caption" tone="muted">
              Tap ⚡ to add one for today. Templates without an amount open the form so you only type the amount.
            </Text>
            <Card padded={false} style={styles.list}>
              {data.templates.map((template, index) => {
                const category = template.categoryId ? data.categoriesById.get(template.categoryId) : undefined;
                return (
                  <View key={template.id}>
                    {index > 0 && <Divider inset={68} />}
                    <View style={styles.rowPad}>
                      <ListRow
                        title={template.name}
                        subtitle={subtitle(template)}
                        left={
                          template.kind === 'transfer' ? (
                            <IconBadge icon="arrow-left-right" color={TRANSFER_BADGE_COLOR} />
                          ) : (
                            <CategoryBadge category={category} />
                          )
                        }
                        onPress={reordering ? undefined : () => openEditor(template.id)}
                        right={
                          reordering ? (
                            <View style={styles.arrows}>
                              <IconButton
                                icon="arrow-up"
                                label={`Move ${template.name} up`}
                                variant="plain"
                                size={36}
                                onPress={() => void moveTemplate(db, template.id, -1)}
                              />
                              <IconButton
                                icon="arrow-down"
                                label={`Move ${template.name} down`}
                                variant="plain"
                                size={36}
                                onPress={() => void moveTemplate(db, template.id, 1)}
                              />
                            </View>
                          ) : template.amountMinor !== null ? (
                            <IconButton icon="zap" label={`Add ${template.name} now`} size={36} onPress={() => void quickLog(template)} />
                          ) : (
                            <IconButton
                              icon="plus"
                              label={`Add ${template.name}, entering the amount`}
                              size={36}
                              onPress={() =>
                                router.push({
                                  pathname: '/transaction',
                                  params: {
                                    drafts: encodeDrafts([
                                      {
                                        kind: template.kind,
                                        amountMinor: null,
                                        categoryId: template.categoryId,
                                        accountId: template.accountId,
                                        toAccountId: template.toAccountId,
                                        note: template.note || template.name,
                                        occurredOn: todayIso(),
                                      },
                                    ]),
                                  },
                                })
                              }
                            />
                          )
                        }
                      />
                    </View>
                  </View>
                );
              })}
            </Card>
            <Button title="New template" icon="plus" variant="secondary" onPress={() => openEditor('new')} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------- editor

function TemplateEditorScreen({ editId }: { editId: string | null }) {
  const t = useTheme();
  const { data, error } = useLiveQuery(
    async (db) => {
      const [template, categories, accounts] = await Promise.all([
        editId ? getTemplate(db, editId) : null,
        listCategories(db, { includeArchived: Boolean(editId) }),
        listAccounts(db, todayIso()),
      ]);
      return { template, categories, accounts };
    },
    [editId],
  );
  const title = editId ? 'Edit template' : 'New template';

  if (error || (data && editId && !data.template)) {
    return (
      <View style={[styles.flex, { backgroundColor: t.background }]}>
        <Stack.Screen options={{ title }} />
        <EmptyState icon="circle-alert" title="Template not found" message="It may have been deleted on another device." action="Go back" onAction={() => router.back()} />
      </View>
    );
  }
  if (!data) {
    return (
      <View style={[styles.content, styles.flex, { backgroundColor: t.background }]}>
        <Stack.Screen options={{ title }} />
        <Skeleton height={50} />
        <Skeleton height={44} />
        <Skeleton height={72} />
      </View>
    );
  }
  // Keyed so the form's initial values come from the loaded template exactly once.
  return <TemplateForm key={editId ?? 'new'} title={title} template={data.template} categories={data.categories} accounts={data.accounts} />;
}

function TemplateForm({
  title,
  template,
  categories,
  accounts,
}: {
  title: string;
  template: Template | null;
  categories: Category[];
  accounts: Account[];
}) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();
  const [name, setName] = useState(template?.name ?? '');
  const [kind, setKind] = useState<TxKind>(template?.kind ?? 'expense');
  const [amountText, setAmountText] = useState(template?.amountMinor ? minorToPlain(template.amountMinor) : '');
  const [categoryId, setCategoryId] = useState<string | null>(template?.categoryId ?? OTHER_EXPENSE_ID);
  const [accountId, setAccountId] = useState<string | null>(template?.accountId ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(template?.toAccountId ?? null);
  const [note, setNote] = useState(template?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountMinor = amountText.trim() === '' ? null : parseAmountToMinor(amountText);
  const amountInvalid = amountText.trim() !== '' && (amountMinor === null || amountMinor <= 0);

  function changeKind(next: TxKind) {
    setKind(next);
    if (next !== 'transfer' && !categories.some((c) => c.id === categoryId && c.kind === next)) {
      setCategoryId(next === 'expense' ? OTHER_EXPENSE_ID : OTHER_INCOME_ID);
    }
  }

  async function save() {
    if (amountInvalid) return;
    setSaving(true);
    setError(null);
    try {
      await saveTemplate(
        db,
        {
          name,
          kind,
          amountMinor,
          categoryId: kind === 'transfer' ? null : categoryId,
          accountId,
          toAccountId: kind === 'transfer' ? toAccountId : null,
          note,
        },
        template?.id,
      );
      toast({ message: template ? 'Template saved' : `Template “${name.trim()}” created` });
      router.back();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function remove() {
    if (!template) return;
    Alert.alert(`Delete “${template.name}”?`, 'Transactions already added with it stay as they are.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteTemplate(db, template.id);
          toast({ message: 'Template deleted', action: { label: 'Undo', onPress: () => void restoreTemplate(db, template.id) } });
          router.back();
        },
      },
    ]);
  }

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: t.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Chai, Metro, Lunch"
          maxLength={TEMPLATE_NAME_MAX}
          autoFocus={!template}
          error={error}
        />
        <Segmented
          options={[
            { value: 'expense', label: 'Expense', color: t.expense },
            { value: 'income', label: 'Income', color: t.income },
            { value: 'transfer', label: 'Transfer', color: t.primary },
          ]}
          value={kind}
          onChange={changeKind}
        />
        <TextField
          label="Amount (optional)"
          prefix={currencySymbol(currency)}
          value={amountText}
          onChangeText={setAmountText}
          placeholder="Ask each time"
          keyboardType="decimal-pad"
          helper="With an amount, one tap adds it. Leave empty to type the amount each time."
          error={amountInvalid ? 'Enter an amount greater than zero, or leave it empty.' : null}
        />
        {kind === 'transfer' ? (
          <>
            <AccountSelect label="From" accounts={accounts} value={accountId} onChange={setAccountId} exclude={toAccountId} noneLabel="Outside Finora" />
            <AccountSelect label="To" accounts={accounts} value={toAccountId} onChange={setToAccountId} exclude={accountId} noneLabel="Outside Finora" />
          </>
        ) : (
          <>
            <CategoryPicker categories={categories.filter((c) => c.kind === kind)} value={categoryId} onChange={setCategoryId} />
            {accounts.length > 0 && (
              <AccountSelect
                label={kind === 'expense' ? 'Paid from' : 'Received in'}
                accounts={accounts}
                value={accountId}
                onChange={setAccountId}
                noneLabel="No account"
              />
            )}
          </>
        )}
        <TextField label="Note" value={note} onChangeText={setNote} placeholder="Defaults to the name" maxLength={200} />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border, backgroundColor: t.background }]}>
        {template && <Button title="Delete" icon="trash-2" variant="danger" onPress={remove} style={styles.sideButton} />}
        <Button title={template ? 'Save' : 'Create template'} onPress={save} loading={saving} disabled={name.trim() === '' || amountInvalid} style={styles.flex} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  gap: { gap: space.md },
  list: { gap: 0 },
  rowPad: { paddingHorizontal: space.lg },
  arrows: { flexDirection: 'row' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  sideButton: { paddingHorizontal: space.lg },
});
