import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect, CategoryBadge, TRANSFER_BADGE_COLOR } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { learnCategory, loadCategoryRules } from '@/db/planning-repository';
import { findExistingDedupeKeys, importTransactions, listCategories } from '@/db/repository';
import { accountLabel } from '@/domain/accounts';
import { formatDay, todayIso } from '@/domain/dates';
import type { AccountWithBalance, Category } from '@/domain/types';
import { useAuth } from '@/features/auth/auth-context';
import { checkBudgetAlerts } from '@/features/budgets/budget-alerts';
import { ProLock } from '@/features/pro/pro-lock';
import { useIsPro } from '@/features/pro/use-is-pro';
import { useSettings } from '@/features/settings/settings-context';
import { AI_SAMPLE_ROWS, largestTable, maskSample, toColumnMapping } from '@/import/ai-mapping';
import { parseStatement } from '@/import/parse-statement';
import { PdfPasswordError, usePdfExtractor } from '@/import/pdf/pdf-extractor';
import { itemsToLines, pdfItemsToTable } from '@/import/pdf/text-to-table';
import { planImport, type PlannedImport } from '@/import/plan-import';
import { OfficePasswordError } from '@/import/office-crypto';
import { readStatementFile } from '@/import/read-file';
import { parseWithMapping } from '@/import/tabular-parser';
import type { ParseResult, Table } from '@/import/types';
import { supabase } from '@/lib/supabase';
import { Icon, type IconName } from '@/ui/icon';
import { Button, Card, IconBadge, Money, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';
import { payeeGroupId, unknownPayees, WhoPaidSection, type PayeeGroup } from '@/features/import/who-paid';
import { withAppLockPaused } from '@/features/lock/lock-pause';

interface PreviewItem extends PlannedImport {
  alreadyImported: boolean;
  selected: boolean;
}

interface Preview {
  fileName: string;
  items: PreviewItem[];
  skippedRows: number;
}

const STEPS: { icon: IconName; text: string }[] = [
  { icon: 'download', text: 'Download your statement (PDF, CSV or Excel) from your bank, card or UPI app, or save the PDF from its email.' },
  { icon: 'file-up', text: 'Choose the file. It is read on your phone, and nothing is uploaded unless you ask Finora to detect an unfamiliar layout.' },
  { icon: 'circle-check', text: 'Review the transactions and import. Duplicates are skipped automatically.' },
];

export default function ImportScreen() {
  const params = useLocalSearchParams<{ accountId?: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const isPro = useIsPro();
  const { user } = useAuth();
  const { currency } = useSettings();

  const [categoriesById, setCategoriesById] = useState<Map<string, Category>>(new Map());
  const [activeCategories, setActiveCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [accountId, setAccountId] = useState<string | null>(params.accountId ?? null);
  const [busy, setBusy] = useState<'reading' | 'importing' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const pdf = usePdfExtractor();
  /** A password-protected statement (PDF or Excel) waiting for its password. */
  const [locked, setLocked] = useState<{ uri: string; name: string; incorrect: boolean; kind: 'pdf' | 'sheet' } | null>(null);
  const [password, setPassword] = useState('');

  useEffect(() => {
    listCategories(db, { includeArchived: true }).then((all) => setCategoriesById(new Map(all.map((c) => [c.id, c]))));
    listCategories(db).then(setActiveCategories);
    listAccounts(db, todayIso()).then((all) => {
      setAccounts(all);
      if (!params.accountId && all.length > 0) setAccountId(all[0].id);
    });
  }, [db, params.accountId]);

  const account = accounts.find((a) => a.id === accountId) ?? null;
  const accountsById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const selectedCount = useMemo(() => preview?.items.filter((i) => i.selected).length ?? 0, [preview]);
  const unknown = useMemo(() => (preview ? unknownPayees(preview.items) : []), [preview]);

  /** Sets the category of every payment to this payee in the file, and remembers it for later imports. */
  async function assignPayee(group: PayeeGroup, categoryId: string) {
    setPreview(
      (p) =>
        p && {
          ...p,
          items: p.items.map((item) =>
            !item.transferReason && payeeGroupId(item.line.description, item.transaction.kind) === group.id
              ? { ...item, transaction: { ...item.transaction, categoryId } }
              : item,
          ),
        },
    );
    if (group.kind !== 'transfer') await learnCategory(db, group.sample, group.kind, categoryId).catch(() => {});
    toast({ message: `${group.label}: ${categoriesById.get(categoryId)?.name ?? 'category'} set for ${group.count} ${group.count === 1 ? 'payment' : 'payments'}` });
  }

  async function showPreview(parsed: ParseResult, fileName: string) {
    const planned = planImport(parsed.lines, account, accounts, await loadCategoryRules(db));
    const existing = await findExistingDedupeKeys(db, planned.map((p) => p.transaction.dedupeKey));
    setPreview({
      fileName,
      skippedRows: parsed.skippedRows,
      items: planned.map((p) => {
        const alreadyImported = existing.has(p.transaction.dedupeKey);
        return { ...p, alreadyImported, selected: !alreadyImported };
      }),
    });
  }

  async function pickFile() {
    const result = await withAppLockPaused(() => DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true }));
    if (result.canceled) return;
    const asset = result.assets[0];
    if (/\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf') {
      await readPdf(asset.uri, asset.name);
      return;
    }
    await readSheet(asset.uri, asset.name);
  }

  /** Reads a CSV or Excel statement on the phone; asks for the password if the workbook is protected. */
  async function readSheet(uri: string, name: string, sheetPassword?: string) {
    setBusy('reading');
    try {
      const tables = await readStatementFile(uri, name, sheetPassword);
      setLocked(null);
      setPassword('');
      const parsed = parseStatement(tables);
      if (parsed && parsed.lines.length > 0) await showPreview(parsed, name);
      else offerAiDetection(tables, name);
    } catch (e) {
      if (e instanceof OfficePasswordError) setLocked({ uri, name, incorrect: e.incorrect, kind: 'sheet' });
      else Alert.alert('Could not read file', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** Reads a PDF statement on the phone; asks for the password if it is protected. */
  async function readPdf(uri: string, name: string, pdfPassword?: string) {
    setBusy('reading');
    try {
      const items = await pdf.extract(await new File(uri).base64(), pdfPassword);
      setLocked(null);
      setPassword('');
      if (items.length === 0) {
        Alert.alert(
          'This PDF has no readable text',
          'It looks like a scanned image. Download the e-statement from your bank’s app or net banking instead, or use its CSV / Excel download.',
        );
        return;
      }
      const table = pdfItemsToTable(items);
      const parsed = table ? parseStatement([table]) : null;
      if (parsed && parsed.lines.length > 0) await showPreview(parsed, name);
      // Not recognised: offer AI detection on the text laid out as rows.
      else offerAiDetection([table ?? itemsToLines(items).map((line) => line.cells.map((c) => c.text))], name);
    } catch (e) {
      if (e instanceof PdfPasswordError) setLocked({ uri, name, incorrect: e.incorrect, kind: 'pdf' });
      else Alert.alert('Could not read PDF', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** The built-in parser did not recognise the layout: offer the Gemini fallback, with explicit consent. */
  function offerAiDetection(tables: readonly Table[], fileName: string) {
    const table = largestTable(tables);
    if (!table || table.length === 0) {
      Alert.alert('Empty file', 'This file has no rows to import.');
      return;
    }
    if (!user) {
      Alert.alert(
        'Format not recognised',
        'Finora could not find the transaction columns in this file. Sign in to let Finora detect unfamiliar statement layouts with AI.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/sign-in') },
        ],
      );
      return;
    }
    Alert.alert(
      'Detect this format with AI?',
      `Finora did not recognise this statement layout. It can send the first ${AI_SAMPLE_ROWS} rows to Google Gemini to identify the columns. ` +
        'Account numbers, reference numbers and UPI IDs are masked first. The rest of the file and all amounts are processed only on your phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use AI detection', onPress: () => void detectWithAi(table, fileName) },
      ],
    );
  }

  async function detectWithAi(table: Table, fileName: string) {
    setBusy('reading');
    try {
      const sample = maskSample(table);
      const { data, error } = await supabase.functions.invoke('map-statement', { body: { rows: sample } });
      if (error) throw new Error('AI detection is unavailable right now. Please try again later.');
      const mapping = toColumnMapping(data?.mapping, sample);
      const parsed = mapping ? parseWithMapping(table, mapping, 'ai') : null;
      if (!parsed || parsed.lines.length === 0) {
        Alert.alert(
          'No transactions found',
          'Finora could not find a transaction table in this file. Make sure it is the account or card statement itself. If your bank also offers an Excel or CSV download, that one usually works best.',
        );
        return;
      }
      await showPreview(parsed, fileName);
    } catch (e) {
      Alert.alert('AI detection failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function toggle(index: number) {
    setPreview((p) => p && { ...p, items: p.items.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item)) });
  }

  function setAll(selected: boolean) {
    setPreview((p) => p && { ...p, items: p.items.map((item) => ({ ...item, selected: selected && !item.alreadyImported })) });
  }

  async function runImport() {
    if (!preview) return;
    setBusy('importing');
    try {
      const inserted = await importTransactions(db, preview.items.filter((i) => i.selected).map((i) => i.transaction));
      setPreview(null);
      await checkBudgetAlerts(db, currency);
      toast({ message: `${inserted} transaction${inserted === 1 ? '' : 's'} imported` });
      router.back();
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const title = <Stack.Screen options={{ title: preview ? 'Review import' : 'Import statement' }} />;

  if (!isPro) {
    return (
      <View style={[styles.padded, { flex: 1, backgroundColor: t.background }]}>
        {title}
        <ProLock feature="Statement import" />
      </View>
    );
  }

  if (!preview) {
    return (
      <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={styles.padded}>
        {title}
        <Card>
          {STEPS.map((step, i) => (
            <View key={step.icon} style={styles.step}>
              <IconBadge icon={step.icon} color={t.primary} size={36} />
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  Step {i + 1}
                </Text>
                <Text variant="body">{step.text}</Text>
              </View>
            </View>
          ))}
        </Card>
        {accounts.length > 0 ? (
          <AccountSelect label="Statement of" accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="No account" />
        ) : (
          <Card onPress={() => router.push('/account-form')} accessibilityLabel="Add an account first">
            <View style={styles.step}>
              <IconBadge icon="wallet" color={t.primary} size={36} />
              <Text variant="caption" tone="muted" style={styles.flex}>
                Tip: add the bank account or card first, so imported transactions update its balance and bills.
              </Text>
            </View>
          </Card>
        )}
        <Button title="Choose statement file" icon="file-up" onPress={pickFile} loading={busy === 'reading'} />
        {pdf.element}
        <Sheet visible={locked !== null} title={locked?.kind === 'sheet' ? 'Password-protected Excel file' : 'Password-protected PDF'} onClose={() => setLocked(null)}>
          <Text variant="caption" tone="muted">
            Banks protect emailed statements with a password, usually a mix of your name, date of birth, customer ID, account or
            mobile number. The email the statement came with says which. The password is used only on your phone and is not saved.
          </Text>
          <TextField
            label="Statement password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoFocus
            error={locked?.incorrect ? 'That password is not correct. Try again.' : null}
          />
          <Button
            title="Open statement"
            onPress={() => {
              if (!locked) return;
              if (locked.kind === 'pdf') void readPdf(locked.uri, locked.name, password);
              else void readSheet(locked.uri, locked.name, password);
            }}
            loading={busy === 'reading'}
            disabled={password === '' || busy !== null}
          />
        </Sheet>
        <Text variant="caption" tone="subtle" center>
          Works with bank and credit card statements from SBI, HDFC, ICICI, Axis, Kotak, PNB, Bank of Baroda, Canara, Union Bank,
          IndusInd, Yes Bank, IDFC First, Amex, Paytm and most others, including password-protected files. Card bill payments
          and ATM withdrawals become transfers, so they aren’t counted as spending twice.
        </Text>
      </ScrollView>
    );
  }

  const duplicates = preview.items.filter((i) => i.alreadyImported).length;
  const transferLabel = (item: PreviewItem) => {
    const to = item.transaction.toAccountId ? accountLabel(accountsById.get(item.transaction.toAccountId)!) : null;
    return item.transferReason === 'cash_withdrawal' ? `Cash withdrawal → ${to ?? 'outside Finora'}` : `Card payment → ${to ?? 'choose card later'}`;
  };

  return (
    <View style={[styles.flex, { backgroundColor: t.background }]}>
      {title}
      <View style={styles.reviewHeader}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {preview.fileName}
        </Text>
        <Text variant="caption" tone="muted">
          {preview.items.length} found{account ? ` · into ${accountLabel(account)}` : ''}
          {duplicates > 0 ? ` · ${duplicates} already imported` : ''}
          {preview.skippedRows > 0 ? ` · ${preview.skippedRows} unreadable ${preview.skippedRows === 1 ? 'row' : 'rows'} skipped` : ''}
        </Text>
        <View style={styles.selectRow}>
          <Button title="Select all" variant="ghost" size="md" onPress={() => setAll(true)} />
          <Button title="Select none" variant="ghost" size="md" onPress={() => setAll(false)} />
        </View>
      </View>

      <FlatList
        data={preview.items}
        keyExtractor={(item) => item.transaction.dedupeKey}
        contentContainerStyle={styles.list}
        ListHeaderComponent={<WhoPaidSection groups={unknown} categories={activeCategories} currency={currency} onAssign={(g, id) => void assignPayee(g, id)} />}
        renderItem={({ item, index }) => {
          const category = item.transaction.categoryId ? categoriesById.get(item.transaction.categoryId) : undefined;
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.selected, disabled: item.alreadyImported }}
              disabled={item.alreadyImported}
              onPress={() => toggle(index)}
              style={[styles.previewRow, { borderColor: t.border, opacity: item.alreadyImported ? 0.45 : 1 }]}>
              <View style={[styles.checkbox, { borderColor: item.selected ? t.primary : t.borderStrong, backgroundColor: item.selected ? t.primary : 'transparent' }]}>
                {item.selected && <Icon name="check" size={14} color={t.onPrimary} strokeWidth={3} />}
              </View>
              {item.transferReason ? <IconBadge icon="arrow-left-right" color={TRANSFER_BADGE_COLOR} size={34} /> : <CategoryBadge category={category} size={34} />}
              <View style={styles.flex}>
                <Text variant="label" numberOfLines={1}>
                  {item.line.description || 'No description'}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {formatDay(item.line.occurredOn)}
                  {item.transferReason ? ` · ${transferLabel(item)}` : category ? ` · ${category.name}` : ''}
                  {item.alreadyImported ? ' · already imported' : ''}
                </Text>
              </View>
              <Money minor={item.line.amountMinor} kind={item.transaction.kind} currency={currency} variant="label" />
            </Pressable>
          );
        }}
      />

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        <Button title="Cancel" variant="secondary" onPress={() => setPreview(null)} disabled={busy !== null} style={styles.cancel} />
        <Button
          title={`Import ${selectedCount}`}
          onPress={runImport}
          disabled={selectedCount === 0}
          loading={busy === 'importing'}
          style={styles.flex}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  padded: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  step: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  reviewHeader: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.xs },
  selectRow: { flexDirection: 'row', gap: space.sm, marginLeft: -space.lg },
  list: { paddingHorizontal: space.lg, paddingBottom: space.lg },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth },
  checkbox: { width: 22, height: 22, borderRadius: radius.sm - 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  cancel: { paddingHorizontal: space.xl },
});
