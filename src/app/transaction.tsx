import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect, CategoryPicker } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import {
  createTransaction,
  deleteTransaction,
  getSetting,
  getTransaction,
  listCategories,
  restoreTransaction,
  setSetting,
  updateTransaction,
} from '@/db/repository';
import { learnCategory, learnedCategory, loadCategoryRules } from '@/db/planning-repository';
import type { Template } from '@/db/templates-repository';
import { accountLabel } from '@/domain/accounts';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID, suggestCategoryId } from '@/domain/categories';
import { nowIstTime, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account, Category, TxKind } from '@/domain/types';
import { useAiGate } from '@/features/ask/ai-gate';
import { buildAssistantContext } from '@/features/ask/assistant-context';
import { checkBudgetAlerts } from '@/features/budgets/budget-alerts';
import { confirmCapture } from '@/features/capture/captures-repository';
import { afterSave, saveMessage } from '@/features/quick-add/after-save';
import { scanReceipt } from '@/features/quick-add/receipt-ocr';
import { maybeAskForReview } from '@/features/review/ask-for-review';
import { useSettings } from '@/features/settings/settings-context';
import { SaveTemplateSheet } from '@/features/templates/save-template-sheet';
import { QuickLineInput } from '@/features/templates/quick-line-input';
import { TemplateStrip } from '@/features/templates/template-strip';
import { decodeDrafts, type TxDraft } from '@/features/voice/drafts';
import { VoiceButton } from '@/features/voice/voice-button';
import { VoiceSheet } from '@/features/voice/voice-sheet';
import { KeyboardView } from '@/ui/keyboard-view';
import { useDiscardGuard } from '@/ui/use-discard-guard';
import { DateField } from '@/ui/date-field';
import { TimeField } from '@/ui/time-field';
import { Icon } from '@/ui/icon';
import { Button, Card, IconButton, ListRow, Segmented, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const LAST_ACCOUNT_KEY = 'last_account_id';
const KIND_LABEL: Record<TxKind, string> = { expense: 'Expense', income: 'Income', transfer: 'Transfer' };
/** Voice entry needs a file on the device; the web recorder produces a blob instead. */

export default function TransactionEditorScreen() {
  const params = useLocalSearchParams<{
    id?: string;
    kind?: TxKind;
    accountId?: string;
    toAccountId?: string;
    amount?: string;
    note?: string;
    /** JSON list of drafts to review one by one (voice entry, templates). */
    drafts?: string;
    /** "1" opens voice entry straight away (e.g. from a mic button elsewhere). */
    voice?: string;
    /** "1" starts with "Bought on EMI" on (from "Can I afford it?"). */
    emi?: string;
    /** A category chosen elsewhere (e.g. in "Can I afford it?"). */
    categoryId?: string;
    /** A captured payment being confirmed: marked added once this form is saved. */
    captureId?: string;
  }>();
  const id = params.id;
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();
  const gate = useAiGate();

  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<TxKind>(params.kind ?? 'expense');
  const [amountText, setAmountText] = useState(params.amount ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(params.categoryId ?? OTHER_EXPENSE_ID);
  const [accountId, setAccountId] = useState<string | null>(params.accountId ?? null);
  const [toAccountId, setToAccountId] = useState<string | null>(params.toAccountId ?? null);
  const [occurredOn, setOccurredOn] = useState(todayIso);
  /** Time of day in IST; a new entry starts at "now". Null = no time recorded. */
  const [occurredTime, setOccurredTime] = useState<string | null>(() => (params.id ? null : nowIstTime()));
  const [note, setNote] = useState(params.note ?? '');
  /** A new card purchase bought on EMI: after saving, the EMI is set up next. */
  const [onEmi, setOnEmi] = useState(params.emi === '1');
  const [touched, setTouched] = useState(false);
  /** True once the user picks a category themselves; then it's remembered for this merchant. */
  const [categoryChosen, setCategoryChosen] = useState(params.categoryId !== undefined);
  const [learned, setLearned] = useState<Map<string, string>>(new Map());
  /** Drafts still to review; the first one is in the form. */
  const [queue, setQueue] = useState<TxDraft[]>([]);
  const [queueTotal, setQueueTotal] = useState(0);
  /** What voice entry heard, shown above the form it filled. */
  const [heard, setHeard] = useState<string | null>(null);
  /** Whether the drafts being reviewed were typed (one line) rather than spoken. */
  const [typed, setTyped] = useState(false);
  const [defaultAccountId, setDefaultAccountId] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  // A new entry with something typed (or a photo) is not thrown away by an accidental back press.
  const hasUnsavedInput =
    !id && !saving && (amountText.trim() !== (params.amount ?? '') || note.trim() !== (params.note ?? '').trim());
  const allowLeave = useDiscardGuard(hasUnsavedInput);
  /** Closes the form on purpose (after saving), past the discard guard. */
  function close() {
    allowLeave();
    router.back();
  }

  /** Puts a draft into the form. Unknown categories fall back to a learned or suggested one. */
  function applyDraft(d: TxDraft, ctx: { categories: readonly Category[]; rules: Map<string, string>; fallbackAccountId: string | null }) {
    setKind(d.kind);
    setAmountText(d.amountMinor !== null ? minorToPlain(d.amountMinor) : '');
    setOccurredOn(d.occurredOn);
    setOccurredTime(d.occurredOn === todayIso() ? nowIstTime() : null);
    setNote(d.note);
    setTouched(false);
    setCategoryChosen(false);
    if (d.kind === 'transfer') {
      setAccountId(d.accountId);
      setToAccountId(d.toAccountId);
      return;
    }
    const valid = (cid: string | null) => (cid && ctx.categories.some((c) => c.id === cid && c.kind === d.kind) ? cid : null);
    const fallback = d.kind === 'expense' ? OTHER_EXPENSE_ID : OTHER_INCOME_ID;
    setCategoryId(
      valid(d.categoryId) ??
        (d.note ? (valid(learnedCategory(ctx.rules, d.note, d.kind)) ?? valid(suggestCategoryId(d.note, d.kind))) : null) ??
        fallback,
    );
    setAccountId(d.accountId ?? ctx.fallbackAccountId);
    setToAccountId(null);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const [all, allAccounts, existing, lastAccount, rules] = await Promise.all([
        listCategories(db, { includeArchived: Boolean(id) }),
        listAccounts(db, todayIso()),
        id ? getTransaction(db, id) : null,
        getSetting(db, LAST_ACCOUNT_KEY),
        loadCategoryRules(db),
      ]);
      if (!active) return;
      setLearned(rules);
      setCategories(all);
      setAccounts(allAccounts);
      if (existing) {
        setKind(existing.kind);
        setAmountText(minorToPlain(existing.amountMinor));
        setCategoryId(existing.categoryId);
        setAccountId(existing.accountId);
        setToAccountId(existing.toAccountId);
        setOccurredOn(existing.occurredOn);
        setOccurredTime(existing.occurredTime);
        setNote(existing.note);
      } else {
        // New entries default to the account used last time.
        const remembered = allAccounts.find((a) => a.id === lastAccount);
        const fallbackAccountId = remembered?.id ?? allAccounts.find((a) => a.type !== 'credit_card')?.id ?? allAccounts[0]?.id ?? null;
        setDefaultAccountId(fallbackAccountId);
        if (params.kind === 'income') setCategoryId(OTHER_INCOME_ID);
        if (!params.accountId && params.kind !== 'transfer') setAccountId(fallbackAccountId);
        const drafts = decodeDrafts(params.drafts, todayIso());
        if (drafts.length > 0) {
          setQueue(drafts);
          setQueueTotal(drafts.length);
          applyDraft(drafts[0], { categories: all, rules, fallbackAccountId });
        }
      }
      setLoading(false);
    })().catch((e: unknown) => Alert.alert('Could not load transaction', String(e)));
    return () => {
      active = false;
    };
    // applyDraft only sets state; the drafts param is read once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, id, params.accountId, params.kind]);

  // Opened from a mic button elsewhere: start voice entry once the form is ready.
  const voiceRequested = useRef(params.voice === '1' && !id);
  const ensureAi = gate.ensure;
  useEffect(() => {
    if (!voiceRequested.current || loading) return;
    voiceRequested.current = false;
    void ensureAi('voice').then((ok) => {
      if (ok) setVoiceOpen(true);
    });
  }, [ensureAi, loading]);

  const visibleCategories = useMemo(() => categories.filter((c) => c.kind === kind), [categories, kind]);
  const assistantContext = useMemo(
    () => (categories.length > 0 ? buildAssistantContext(todayIso(), currency, categories, accounts) : null),
    [accounts, categories, currency],
  );
  const amountMinor = parseAmountToMinor(amountText);
  const amountValid = amountMinor !== null && amountMinor > 0;
  const transferValid = kind !== 'transfer' || ((accountId !== null || toAccountId !== null) && accountId !== toAccountId);
  const canSave = amountValid && transferValid;
  const reviewing = queueTotal > 1;
  const reviewIndex = queueTotal - queue.length + 1;

  function changeKind(next: TxKind) {
    setKind(next);
    if (next === 'transfer') return;
    if (!categories.some((c) => c.id === categoryId && c.kind === next)) {
      setCategoryId(next === 'expense' ? OTHER_EXPENSE_ID : OTHER_INCOME_ID);
    }
  }

  /** Suggests a category from the note while the user hasn't picked one: learned first, then known merchants. */
  function changeNote(next: string) {
    setNote(next);
    if (id || categoryChosen || kind === 'transfer') return;
    const suggestion = learnedCategory(learned, next, kind) ?? suggestCategoryId(next, kind);
    if (categories.some((c) => c.id === suggestion)) setCategoryId(suggestion);
  }

  function chooseCategory(next: string) {
    setCategoryId(next);
    setCategoryChosen(true);
  }

  async function startVoice() {
    if (!(await gate.ensure('voice'))) return;
    setVoiceOpen(true);
  }

  /**
   * Scan a receipt: pick camera or gallery, run ML Kit on the image, prefill
   * amount + date + note from the parse. The user still edits and saves — we
   * never auto-save OCR results, since the parse can be off on crumpled slips.
   */
  function startScan() {
    Alert.alert('Scan a receipt', 'Pick a photo source.', [
      { text: 'Camera', onPress: () => void runScan('camera') },
      { text: 'Gallery', onPress: () => void runScan('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
  async function runScan(source: 'camera' | 'library') {
    try {
      const draft = await scanReceipt(source);
      if (!draft) return; // cancelled picker
      if (draft.amountMinor !== null) setAmountText(minorToPlain(draft.amountMinor));
      if (draft.occurredOn) setOccurredOn(draft.occurredOn);
      if (draft.merchant) changeNote(draft.merchant);
      toast({
        message:
          draft.amountMinor === null
            ? 'Couldn’t find a total — enter the amount yourself.'
            : 'Filled in from receipt. Check, then save.',
        tone: draft.amountMinor === null ? 'error' : 'info',
      });
    } catch (e) {
      Alert.alert('Could not scan', e instanceof Error ? e.message : String(e));
    }
  }

  function receiveDrafts(drafts: TxDraft[], heardText: string) {
    setVoiceOpen(false);
    setQueue(drafts);
    setQueueTotal(drafts.length);
    setHeard(heardText || null);
    setTyped(false);
    applyDraft(drafts[0], { categories, rules: learned, fallbackAccountId: defaultAccountId });
  }

  /** The next draft, or close when there are none left. */
  function advance(message: string | null) {
    const rest = queue.slice(1);
    if (rest.length === 0) {
      if (message) toast({ message });
      close();
      return;
    }
    setQueue(rest);
    applyDraft(rest[0], { categories, rules: learned, fallbackAccountId: defaultAccountId });
    if (message) toast({ message: `${message} · ${rest.length} more to review` });
  }

  /**
   * Fills the form from a template without saving: the amount or how it was paid often differs (auto fare
   * by cash today, UPI tomorrow), so the user checks it and taps Save.
   */
  function pickTemplate(template: Template) {
    applyDraft(
      {
        kind: template.kind,
        amountMinor: template.amountMinor,
        categoryId: template.categoryId,
        accountId: template.accountId,
        toAccountId: template.toAccountId,
        note: template.note || template.name,
        occurredOn,
      },
      { categories, rules: learned, fallbackAccountId: accountId ?? defaultAccountId },
    );
    toast({
      message: template.amountMinor === null ? `Enter the amount for ${template.name}` : 'Filled in. Check the amount and how you paid, then Save.',
      tone: 'info',
    });
  }

  async function save() {
    setTouched(true);
    if (!canSave) return;
    setSaving(true);
    try {
      const input = {
        kind,
        amountMinor: amountMinor!,
        categoryId: kind === 'transfer' ? null : categoryId,
        accountId,
        toAccountId: kind === 'transfer' ? toAccountId : null,
        note: note.trim(),
        occurredOn,
        occurredTime,
      };
      let savedId = id;
      if (id) await updateTransaction(db, id, input);
      else savedId = await createTransaction(db, input);
      if (!id && params.captureId && savedId) await confirmCapture(db, params.captureId, savedId, input.categoryId, kind);
      if (kind !== 'transfer' && accountId) await setSetting(db, LAST_ACCOUNT_KEY, accountId);
      if (kind !== 'transfer' && categoryChosen && categoryId && note.trim()) await learnCategory(db, note, kind, categoryId);
      if (kind === 'expense') await checkBudgetAlerts(db, currency);
      // Haptic, streak and roast only on a brand-new entry: an edit is not a moment to celebrate.
      const message = id
        ? 'Changes saved'
        : saveMessage(`${KIND_LABEL[kind]} added`, await afterSave(db, { amountMinor: input.amountMinor, kind, currency }));
      if (queue.length > 1) {
        setSaving(false);
        advance(message);
        return;
      }
      toast({ message });
      if (emiAvailable && onEmi && !id && savedId) {
        // Straight on to the instalments, with the purchase filled in.
        allowLeave();
        router.replace({ pathname: '/emi-form', params: { txId: savedId } });
        return;
      }
      close();
      if (!id) void maybeAskForReview(db);
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  async function remove() {
    if (!id) return;
    await deleteTransaction(db, id);
    toast({ message: 'Transaction deleted', action: { label: 'Undo', onPress: () => void restoreTransaction(db, id) } });
    close();
  }

  if (loading) {
    return (
      <View style={[styles.content, { backgroundColor: t.background, flex: 1 }]}>
        <Skeleton height={44} />
        <Skeleton height={72} />
        <Skeleton height={50} />
        <Skeleton height={50} />
      </View>
    );
  }

  const nonCardAccounts = accounts;
  const title = id ? 'Edit transaction' : reviewing ? `Review ${reviewIndex} of ${queueTotal}` : `New ${KIND_LABEL[kind].toLowerCase()}`;
  const selectedCategory = categories.find((c) => c.id === categoryId);
  const selectedAccount = accounts.find((a) => a.id === accountId);
  // Card purchases can be paid in EMIs (the card needs its bill date to schedule them).
  const emiAvailable = kind === 'expense' && selectedAccount?.type === 'credit_card' && selectedAccount.statementDay !== null;
  const templateSummary =
    kind === 'transfer'
      ? 'Transfer between accounts'
      : [selectedCategory?.name, selectedAccount ? accountLabel(selectedAccount) : null].filter(Boolean).join(' · ');

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen
        options={{
          title,
          headerRight: !id
            ? () => (
                <View style={styles.headerActions}>
                  <IconButton icon="camera" label="Scan a receipt" onPress={startScan} size={36} />
                  <VoiceButton onPress={() => void startVoice()} size={36} variant="plain" />
                </View>
              )
            : undefined,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!id && queueTotal === 0 && <TemplateStrip onPick={pickTemplate} />}
        {!id && queueTotal === 0 && (
          <QuickLineInput
            onDrafts={(drafts, text) => {
              receiveDrafts(drafts, text);
              setTyped(true);
            }}
          />
        )}

        {heard && queue.length > 0 && (
          <View style={[styles.heard, { backgroundColor: t.primarySoft }]}>
            <Icon name="sparkles" size={16} color={t.primary} />
            <Text variant="caption" color={t.primary} style={styles.flex} numberOfLines={3}>
              {typed ? `From “${heard}”` : `Heard “${heard}”`}. Check the details, then save.
            </Text>
          </View>
        )}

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
          label="Amount"
          large
          prefix={currencySymbol(currency)}
          value={amountText}
          onChangeText={setAmountText}
          placeholder="0"
          keyboardType="decimal-pad"
          autoFocus={!id && !params.amount && !params.drafts && params.voice !== '1'}
          error={(touched || amountText !== '') && !amountValid ? 'Enter an amount greater than zero.' : null}
        />

        {kind === 'transfer' ? (
          <>
            <AccountSelect label="From" accounts={accounts} value={accountId} onChange={setAccountId} exclude={toAccountId} noneLabel="Outside Finora" />
            <AccountSelect label="To" accounts={accounts} value={toAccountId} onChange={setToAccountId} exclude={accountId} noneLabel="Outside Finora" />
            {touched && !transferValid && (
              <Text variant="caption" tone="expense">
                Choose two different accounts, or one account and “Outside Finora”.
              </Text>
            )}
          </>
        ) : (
          <>
            <CategoryPicker categories={visibleCategories} value={categoryId} onChange={chooseCategory} onManage={() => router.push('/categories')} />
            {nonCardAccounts.length > 0 && (
              <AccountSelect
                label={kind === 'expense' ? 'Paid from' : 'Received in'}
                accounts={nonCardAccounts}
                value={accountId}
                onChange={setAccountId}
                noneLabel="No account"
              />
            )}
          </>
        )}

        {emiAvailable && !reviewing && (
          <Card>
            {id ? (
              <ListRow
                title="EMI"
                subtitle="Pay this purchase in monthly instalments, or see its EMI"
                chevron
                onPress={() => {
                  allowLeave();
                  router.push({ pathname: '/emi-form', params: { txId: id } });
                }}
              />
            ) : (
              <ListRow
                title="Bought on EMI"
                subtitle={onEmi ? 'You will set up the instalments next' : 'Paid in monthly instalments on this card'}
                onPress={() => setOnEmi(!onEmi)}
                right={
                  <Switch
                    value={onEmi}
                    onValueChange={setOnEmi}
                    trackColor={{ true: t.primary, false: t.borderStrong }}
                    thumbColor="#FFFFFF"
                    accessibilityLabel="Bought on EMI"
                  />
                }
              />
            )}
          </Card>
        )}

        <DateField label="Date" value={occurredOn} onChange={setOccurredOn} />
        <TimeField label="Time (IST)" value={occurredTime} onChange={setOccurredTime} />

        <TextField
          label="Note"
          value={note}
          onChangeText={changeNote}
          placeholder={kind === 'transfer' ? 'e.g. Credit card bill' : kind === 'income' ? 'e.g. November salary' : 'e.g. Dinner with friends'}
          maxLength={200}
        />


        {!reviewing && (
          <Button title="Save as template" icon="zap" variant="ghost" size="md" onPress={() => setTemplateOpen(true)} style={styles.templateButton} />
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border, backgroundColor: t.background }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={remove} style={styles.sideButton} />}
        {!id && queue.length > 1 && <Button title="Skip" variant="secondary" onPress={() => advance(null)} style={styles.sideButton} />}
        <Button title={id ? 'Save' : emiAvailable && onEmi ? 'Next: EMI details' : `Add ${KIND_LABEL[kind].toLowerCase()}`} onPress={save} disabled={!canSave && touched} loading={saving} style={styles.flex} />
      </View>

      <VoiceSheet visible={voiceOpen} context={assistantContext} onClose={() => setVoiceOpen(false)} onDrafts={receiveDrafts} />
      <SaveTemplateSheet
        visible={templateOpen}
        onClose={() => setTemplateOpen(false)}
        draft={{
          kind,
          amountMinor: amountValid ? amountMinor : null,
          categoryId: kind === 'transfer' ? null : categoryId,
          accountId,
          toAccountId: kind === 'transfer' ? toAccountId : null,
          note: note.trim(),
        }}
        suggestedName={note.trim() || (kind === 'transfer' ? 'Transfer' : (selectedCategory?.name ?? ''))}
        summary={templateSummary}
      />
      {gate.element}
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  sideButton: { paddingHorizontal: space.lg },
  heard: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.md },
  templateButton: { alignSelf: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
