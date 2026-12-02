import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { annualCtcMinor, computePayslip, EMPTY_PAYSLIP, LINE_INFO, parsePayslipText, type Payslip } from '@/features/payslip/payslip';
import { loadPayslip, savePayslip } from '@/features/payslip/payslip-store';
import { tdsPreview } from '@/features/payslip/tax';
import { useSettings } from '@/features/settings/settings-context';
import { Button, Card, Divider, IconBadge, ProgressBar, Screen, SectionHeader, Segmented, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

type NumericKey = (typeof LINE_INFO)[number]['key'];
type Values = Record<NumericKey, string>;

const SIDES = [
  { side: 'earning' as const, title: 'Earnings' },
  { side: 'deduction' as const, title: 'Deductions' },
  { side: 'employer' as const, title: 'Paid by your employer, not to you' },
];

const emptyValues = (): Values => Object.fromEntries(LINE_INFO.map((l) => [l.key, ''])) as Values;

function valuesFrom(p: Payslip): Values {
  return Object.fromEntries(LINE_INFO.map((l) => [l.key, p[l.key] > 0 ? minorToPlain(p[l.key]) : ''])) as Values;
}

const minorOrZero = (text: string): number => Math.max(parseAmountToMinor(text) ?? 0, 0);

export default function PayslipScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency).replace(/\.00$/, '');

  const [mode, setMode] = useState<'paste' | 'form'>('paste');
  const [pasted, setPasted] = useState('');
  const [values, setValues] = useState<Values>(emptyValues);
  const [declaredNet, setDeclaredNet] = useState('');
  const [annualCtcText, setAnnualCtcText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    loadPayslip(db)
      .then((s) => {
        if (!active || !s) return;
        setValues(valuesFrom(s.payslip));
        setDeclaredNet(s.payslip.declaredNetMinor !== null ? minorToPlain(s.payslip.declaredNetMinor) : '');
        setAnnualCtcText(s.annualCtcMinor ? minorToPlain(s.annualCtcMinor) : '');
        setMode('form');
        setSaved(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db]);

  const payslip: Payslip = {
    ...EMPTY_PAYSLIP,
    ...(Object.fromEntries(LINE_INFO.map((l) => [l.key, minorOrZero(values[l.key])])) as Pick<Payslip, NumericKey>),
    declaredNetMinor: declaredNet.trim() ? parseAmountToMinor(declaredNet) : null,
  };
  const typedCtc = parseAmountToMinor(annualCtcText);
  const result = computePayslip(payslip);
  const hasData = result.grossMinor > 0;
  const ctcYear = annualCtcMinor(payslip, typedCtc);
  const tax = hasData ? tdsPreview(result.grossMinor, payslip.bonusMinor, payslip.tdsMinor, todayIso()) : null;

  function setValue(key: NumericKey, text: string) {
    setValues((v) => ({ ...v, [key]: text }));
    setSaved(false);
  }

  function readPasted() {
    const { payslip: parsed, found } = parsePayslipText(pasted);
    if (found.length === 0) {
      Alert.alert('Nothing recognised', 'Could not find any salary lines in that text. Try pasting the whole payslip, or enter the amounts yourself.');
      return;
    }
    setValues(valuesFrom(parsed));
    setDeclaredNet(parsed.declaredNetMinor !== null ? minorToPlain(parsed.declaredNetMinor) : '');
    setMode('form');
    setSaved(false);
    toast({ message: `Read ${found.length} line${found.length === 1 ? '' : 's'}. Please check the amounts below.`, tone: 'info' });
  }

  async function save() {
    setSaving(true);
    try {
      await savePayslip(db, { payslip, annualCtcMinor: typedCtc !== null && typedCtc > 0 ? typedCtc : null });
      setSaved(true);
      toast({ message: 'Payslip saved on this phone' });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Payslip & tax' }} />
      <Text tone="muted">See what each line of your salary means, how much of your CTC reaches your bank, and how your tax is shaping up.</Text>

      <Segmented
        options={[
          { value: 'paste', label: 'Paste payslip' },
          { value: 'form', label: 'Enter amounts' },
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === 'paste' ? (
        <View style={styles.group}>
          <TextField
            label="Payslip text"
            value={pasted}
            onChangeText={setPasted}
            placeholder={'Copy the text of your payslip (from the PDF or email) and paste it here.\n\nBasic 50,000\nHRA 20,000\nProvident Fund 6,000 ...'}
            multiline
            numberOfLines={8}
            textAlignVertical="top"
            style={styles.paste}
          />
          <Button title="Read my payslip" icon="file-text" onPress={readPasted} disabled={pasted.trim().length < 10} />
          <Text variant="caption" tone="muted">
            Everything is read on your phone. Nothing is uploaded. You will be able to correct any amount before it is used.
          </Text>
        </View>
      ) : (
        <View style={styles.group}>
          {SIDES.map(({ side, title }) => (
            <View key={side} style={styles.group}>
              <SectionHeader title={title} />
              <Card>
                <View style={styles.fields}>
                  {LINE_INFO.filter((l) => l.side === side).map((l) => (
                    <TextField
                      key={l.key}
                      label={`${l.label} (a month)`}
                      prefix={currencySymbol(currency)}
                      value={values[l.key]}
                      onChangeText={(text) => setValue(l.key, text)}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  ))}
                </View>
              </Card>
            </View>
          ))}
          <SectionHeader title="To check against" />
          <Card>
            <View style={styles.fields}>
              <TextField
                label="Net pay printed on your slip (optional)"
                prefix={currencySymbol(currency)}
                value={declaredNet}
                onChangeText={(v) => {
                  setDeclaredNet(v);
                  setSaved(false);
                }}
                placeholder="0"
                keyboardType="decimal-pad"
                helper="We compare it with our own sum to catch missing lines."
              />
              <TextField
                label="Your yearly CTC (optional)"
                prefix={currencySymbol(currency)}
                value={annualCtcText}
                onChangeText={(v) => {
                  setAnnualCtcText(v);
                  setSaved(false);
                }}
                placeholder="0"
                keyboardType="decimal-pad"
                helper="From your offer letter. If blank, we estimate it from this slip."
              />
            </View>
          </Card>
        </View>
      )}

      {hasData && (
        <>
          <View style={styles.group}>
            <SectionHeader title="In hand vs CTC" />
            <Card>
              <Text variant="caption" tone="muted">
                Lands in your bank each month
              </Text>
              <Text variant="display" tabular>
                {money(result.inHandMinor)}
              </Text>
              <ProgressBar value={Math.min(Math.max(result.inHandShareOfCtc, 0), 1)} color={t.primary} />
              <Text tabular>
                That is {Math.round(result.inHandShareOfCtc * 100)}% of your monthly CTC of {money(result.monthlyCtcMinor)}. The rest goes to tax, PF and other deductions.
              </Text>
              <Divider />
              <Row label="Gross earnings" value={money(result.grossMinor)} />
              <Row label="Total deductions" value={`−${money(result.deductionsMinor)}`} />
              <Row label="Employer PF (in your CTC)" value={money(payslip.pfEmployerMinor)} />
              <Row label={typedCtc ? 'Yearly CTC (yours)' : 'Yearly CTC (estimated from this slip)'} value={money(ctcYear)} strong />
              <Row label="Yearly in-hand (this slip x 12)" value={money(result.inHandMinor * 12)} strong />
            </Card>
          </View>

          {result.flags.length > 0 && (
            <View style={styles.group}>
              <SectionHeader title="Worth a look" />
              {result.flags.map((flag) => (
                <Card key={flag.id}>
                  <View style={styles.flagRow}>
                    <IconBadge icon="circle-alert" color={t.warning} size={32} />
                    <Text style={styles.flex}>{flag.text}</Text>
                  </View>
                </Card>
              ))}
            </View>
          )}

          <View style={styles.group}>
            <SectionHeader title="What each line means" />
            <Card padded={false} style={styles.lines}>
              {LINE_INFO.filter((l) => payslip[l.key] > 0).map((l, i) => (
                <View key={l.key}>
                  {i > 0 && <Divider />}
                  <View style={styles.line}>
                    <View style={styles.lineHead}>
                      <Text variant="bodyStrong" style={styles.flex}>
                        {l.label}
                      </Text>
                      <Text variant="bodyStrong" tabular color={l.side === 'deduction' ? t.expense : undefined}>
                        {l.side === 'deduction' ? '−' : ''}
                        {money(payslip[l.key])}
                      </Text>
                    </View>
                    <Text variant="caption" tone="muted">
                      {l.meaning}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          </View>

          {tax && (
            <View style={styles.group}>
              <SectionHeader title={`Tax preview · ${tax.fyLabel}`} />
              <Card>
                <Row label={`TDS deducted so far (${tax.monthsElapsed} month${tax.monthsElapsed === 1 ? '' : 's'})`} value={money(tax.deductedSoFarMinor)} />
                <Row label="TDS for the whole year at this rate" value={money(tax.projectedYearMinor)} />
                <Divider />
                <Row label="Yearly salary (taxable estimate)" value={money(tax.estimate.grossAnnualMinor)} />
                <Row label="After ₹75,000 standard deduction" value={money(tax.estimate.taxableMinor)} />
                <Row label="Estimated tax incl. 4% cess" value={money(tax.estimate.totalTaxMinor)} strong />
                <Divider />
                <Text variant="bodyStrong" tabular color={tax.refundMinor >= 0 ? t.income : t.expense}>
                  {payslip.tdsMinor === 0 && tax.estimate.totalTaxMinor === 0
                    ? 'No tax expected on this salary under the new regime.'
                    : tax.refundMinor >= 0
                      ? `Likely refund of about ${money(tax.refundMinor)} when you file`
                      : `Likely tax still to pay: about ${money(-tax.refundMinor)}`}
                </Text>
                <Text variant="caption" tone="muted">
                  An estimate only. It uses the new tax regime (slabs of 0, 5, 10, 15, 20, 25 and 30% from ₹4 lakh, rebate up to ₹12 lakh taxable income) and assumes this month repeats all year, with any bonus counted once. It ignores other income and, under the old regime, deductions such as 80C and HRA. Your Form 16 has the real figure; check it against this.
                </Text>
              </Card>
            </View>
          )}

          <Button title={saved ? 'Saved on this phone' : 'Save this payslip'} icon={saved ? 'check' : 'download'} variant={saved ? 'secondary' : 'primary'} onPress={save} loading={saving} disabled={saved} />
        </>
      )}
    </Screen>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? 'default' : 'muted'} style={styles.flex}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'body'} tabular>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: space.sm },
  fields: { gap: space.md },
  paste: { minHeight: 160 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flagRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  lines: { paddingHorizontal: space.lg, gap: 0 },
  line: { paddingVertical: space.md, gap: space.xs },
  lineHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
