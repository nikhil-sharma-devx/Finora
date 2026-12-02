/**
 * "Can I afford it?": the ways to pay, side by side. A scrollable row of option cards (your money, each
 * card in full, each card on EMI) with a verdict on each; the chosen one is explained below, with limit
 * use against the user's comfort limit and, for an EMI, how monthly fixed costs change.
 */
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Verdict } from '@/domain/affordability';
import { formatMonth } from '@/domain/dates';
import { EMI_OPTION_TENURES, type EmiFeeMode, type PayOption } from '@/domain/pay-options';
import { Icon } from '@/ui/icon';
import { Button, Card, Chip, ProgressBar, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme, type Palette } from '@/ui/theme';

export const EMI_RATE_CHOICES = [
  { label: 'No-cost (0%)', bp: 0 },
  { label: '13%', bp: 1300 },
  { label: '15%', bp: 1500 },
  { label: '18%', bp: 1800 },
];

const VERDICT_LABEL: Record<Verdict, string> = { comfortable: 'Comfortable', tight: 'Tight', not_advisable: 'Not advised' };

export function verdictColor(t: Palette, v: Verdict): string {
  return v === 'comfortable' ? t.income : v === 'tight' ? t.warning : t.expense;
}

function headline(option: PayOption, money: (m: number) => string): string {
  if (option.kind === 'emi' && option.emi) return `${money(option.emi.monthlyMinor)}/month × ${option.emi.tenureMonths}`;
  if (option.kind === 'card') {
    const used = option.card ? `${Math.round(option.card.afterRatio * 100)}% of limit` : 'Pay in full';
    return option.interestFreeDays !== undefined ? `${used} · ${option.interestFreeDays} days to pay` : used;
  }
  return 'Pay now';
}

export function PayOptionsStrip({
  options,
  selectedId,
  recommendedId,
  onSelect,
  money,
}: {
  options: readonly PayOption[];
  selectedId: string;
  recommendedId: string | null;
  onSelect: (id: string) => void;
  money: (m: number) => string;
}) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {options.map((o) => {
        const selected = o.id === selectedId;
        const color = verdictColor(t, o.verdict);
        return (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${o.title}: ${VERDICT_LABEL[o.verdict]}`}
            onPress={() => onSelect(o.id)}
            style={[styles.option, { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border }]}>
            {o.id === recommendedId && (
              <Text variant="caption" tone="primary">
                Best option
              </Text>
            )}
            <View style={styles.optionHead}>
              <Icon name={o.kind === 'money' ? 'wallet' : o.kind === 'emi' ? 'calendar-range' : 'credit-card'} size={18} color={t.text} />
              <Text variant="label" numberOfLines={1} style={styles.flex}>
                {o.title}
              </Text>
            </View>
            <Text variant="caption" tone="muted" numberOfLines={2} tabular>
              {headline(o, money)}
            </Text>
            <View style={[styles.verdict, { backgroundColor: `${color}1F` }]}>
              <Text variant="caption" color={color}>
                {VERDICT_LABEL[o.verdict]}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function PayOptionDetail({
  option,
  extraReasons,
  money,
  amountMinor,
  categoryId,
  emi,
  onEmiChange,
}: {
  option: PayOption;
  /** For "your money": the full check's sentences (budgets, bills before salary, goals). */
  extraReasons?: readonly { severity: 'good' | 'info' | 'warn' | 'bad'; text: string }[];
  money: (m: number) => string;
  amountMinor: number;
  categoryId: string | null;
  emi: { tenureMonths: number; annualRateBp: number; feeText: string; rateText: string; feeMode: EmiFeeMode };
  onEmiChange: (next: { tenureMonths?: number; annualRateBp?: number; feeText?: string; rateText?: string; feeMode?: EmiFeeMode }) => void;
}) {
  const t = useTheme();
  const color = verdictColor(t, option.verdict);
  const reasons = [...option.reasons, ...(extraReasons ?? [])];
  const sev = (s: 'good' | 'info' | 'warn' | 'bad') => (s === 'bad' ? t.expense : s === 'warn' ? t.warning : s === 'info' ? t.textMuted : t.income);

  function record() {
    router.push({
      pathname: '/transaction',
      params: {
        kind: 'expense',
        amount: String(amountMinor / 100),
        ...(option.accountId ? { accountId: option.accountId } : {}),
        ...(option.kind === 'emi' ? { emi: '1' } : {}),
        ...(categoryId ? { categoryId } : {}),
      },
    });
  }

  return (
    <View style={[styles.detail, { borderColor: color, backgroundColor: `${color}12` }]}>
      <Text variant="headline" color={color}>
        {option.title}: {VERDICT_LABEL[option.verdict]}
      </Text>

      {option.card && (
        <View style={styles.limit}>
          <Text variant="caption" tone="muted" tabular>
            Limit used {Math.round(option.card.beforeRatio * 100)}% → {Math.round(option.card.afterRatio * 100)}% (your comfort limit{' '}
            {Math.round(option.card.comfortRatio * 100)}%)
          </Text>
          <View>
            <ProgressBar
              value={Math.min(option.card.afterRatio, 1)}
              color={option.card.afterRatio > 1 ? t.expense : option.card.afterRatio > option.card.comfortRatio ? t.warning : t.primary}
            />
            {/* The comfort line on the bar. */}
            <View style={[styles.comfortMark, { left: `${Math.min(option.card.comfortRatio, 1) * 100}%`, backgroundColor: t.text }]} />
          </View>
        </View>
      )}

      {option.kind === 'emi' && option.emi && (
        <Card>
          <Text variant="label">Instalments</Text>
          <View style={styles.chips}>
            {EMI_OPTION_TENURES.map((n) => (
              <Chip key={n} label={`${n} months`} selected={emi.tenureMonths === n} onPress={() => onEmiChange({ tenureMonths: n })} />
            ))}
          </View>
          <Text variant="label">Interest a year</Text>
          <View style={styles.chips}>
            {EMI_RATE_CHOICES.map((r) => (
              <Chip
                key={r.bp}
                label={r.label}
                selected={emi.rateText === '' && emi.annualRateBp === r.bp}
                onPress={() => onEmiChange({ annualRateBp: r.bp, rateText: '' })}
              />
            ))}
          </View>
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField label="Other rate %" value={emi.rateText} onChangeText={(v) => onEmiChange({ rateText: v })} placeholder="e.g. 16" keyboardType="decimal-pad" />
            </View>
            <View style={styles.flex}>
              <TextField label="Processing fee" value={emi.feeText} onChangeText={(v) => onEmiChange({ feeText: v })} placeholder="0" keyboardType="decimal-pad" />
            </View>
          </View>
          {option.emi.processingFeeMinor > 0 && (
            <>
              <Text variant="label">Processing fee charged</Text>
              <View style={styles.chips}>
                <Chip label="With first EMI" selected={emi.feeMode === 'first'} onPress={() => onEmiChange({ feeMode: 'first' })} />
                <Chip label="Spread over tenure" selected={emi.feeMode === 'spread'} onPress={() => onEmiChange({ feeMode: 'spread' })} />
              </View>
            </>
          )}
          <View style={styles.figures}>
            <Figure label="Each month" value={money(option.emi.monthlyMinor)} />
            <Figure label="Extra cost" value={money(option.emi.totalInterestMinor + option.emi.processingFeeMinor)} />
          </View>
          <View style={[styles.structure, { backgroundColor: t.surfaceAlt }]}>
            <Text variant="label">Monthly fixed costs after this EMI</Text>
            {option.emi.monthlyProjection.slice(0, 4).map((row, i) => (
              <View key={`${row.monthKey}-${i}`} style={styles.projectionRow}>
                <Text variant="caption" tone="muted" style={styles.flex}>
                  {row.monthKey ? formatMonth(row.monthKey) : `Month ${i + 1}`}
                </Text>
                <Text variant="bodyStrong" tabular>
                  {money(row.fixedMinor)}
                </Text>
              </View>
            ))}
            {option.emi.monthlyProjection.length > 4 && (
              <Text variant="caption" tone="subtle" tabular>
                …and {option.emi.monthlyProjection.length - 4} more instalments.
              </Text>
            )}
            {option.emi.fixedRatioAfter !== null && option.emi.fixedRatioBefore !== null && (
              <Text variant="caption" tone="muted" tabular>
                {Math.round(option.emi.fixedRatioBefore * 100)}% → {Math.round(option.emi.fixedRatioAfter * 100)}% of your income for{' '}
                {option.emi.tenureMonths} months. Under 40% is comfortable.
              </Text>
            )}
          </View>
        </Card>
      )}

      <View style={styles.reasons}>
        {reasons.map((r, i) => (
          <View key={i} style={styles.reason}>
            <Icon name={r.severity === 'good' ? 'circle-check' : r.severity === 'info' ? 'info' : 'circle-alert'} size={16} color={sev(r.severity)} />
            <Text variant="caption" style={styles.flex}>
              {r.text}
            </Text>
          </View>
        ))}
      </View>

      <Button
        title={option.kind === 'emi' ? 'Bought it: add as EMI' : option.kind === 'card' ? `Bought it: add on ${option.title}` : 'Bought it: add it'}
        variant="secondary"
        icon="plus"
        onPress={record}
      />
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="headline" tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  strip: { gap: space.sm, paddingVertical: space.xs },
  option: { width: 168, borderRadius: radius.lg, borderWidth: 1.5, padding: space.md, gap: space.xs },
  optionHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  verdict: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2, marginTop: space.xs },
  detail: { borderRadius: radius.xl, borderWidth: 1.5, padding: space.lg, gap: space.md },
  limit: { gap: space.xs },
  comfortMark: { position: 'absolute', top: -3, width: 2, height: 14, borderRadius: 1, opacity: 0.6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row', gap: space.md },
  figures: { flexDirection: 'row', gap: space.lg },
  figure: { flex: 1, gap: 2 },
  structure: { borderRadius: radius.md, padding: space.md, gap: space.xs },
  projectionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reasons: { gap: space.sm },
  reason: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
});
