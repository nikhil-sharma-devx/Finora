import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EMI_TENURES } from '@/domain/emi';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Card, Chip, ProgressBar, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import { emiRealCost } from './emi-cost';

export function EmiSection({ income }: { income: { averageMinor: number; months: number } | null }) {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [priceText, setPriceText] = useState('');
  const [tenure, setTenure] = useState<number>(12);
  const [rateText, setRateText] = useState('15');
  const [feeText, setFeeText] = useState('');

  const price = parseAmountToMinor(priceText);
  const rate = Number(rateText);
  const rateValid = rateText.trim() !== '' && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  const fee = feeText.trim() === '' ? 0 : parseAmountToMinor(feeText);

  const result = useMemo(
    () =>
      price && price > 0 && rateValid && fee !== null
        ? emiRealCost({ priceMinor: price, tenureMonths: tenure, annualRatePct: rate, processingFeeMinor: fee, monthlyIncomeMinor: income?.averageMinor ?? null })
        : null,
    [price, rateValid, rate, fee, tenure, income],
  );

  return (
    <View style={styles.stack}>
      <Text tone="muted">A phone or laptop on EMI costs more than its price tag. See by how much, and how much of your pay it locks up.</Text>

      <TextField label="Price of the item" large prefix={currencySymbol(currency)} value={priceText} onChangeText={setPriceText} placeholder="0" keyboardType="decimal-pad" />

      <View style={styles.field}>
        <Text variant="caption" tone="muted">
          Months
        </Text>
        <View style={styles.chips}>
          {EMI_TENURES.map((m) => (
            <Chip key={m} label={`${m}`} selected={tenure === m} onPress={() => setTenure(m)} />
          ))}
        </View>
      </View>

      <TextField
        label="Yearly interest (%)"
        value={rateText}
        onChangeText={setRateText}
        keyboardType="decimal-pad"
        helper="Put 0 for a no-cost EMI. It can still carry a processing fee and GST."
        error={rateText !== '' && !rateValid ? 'Enter a number from 0 to 100.' : null}
      />
      <TextField
        label="Processing fee (optional)"
        prefix={currencySymbol(currency)}
        value={feeText}
        onChangeText={setFeeText}
        placeholder="0"
        keyboardType="decimal-pad"
        error={feeText !== '' && fee === null ? 'Enter a valid amount.' : null}
      />

      {result && price ? (
        <>
          <Card>
            <Text variant="caption" tone="muted">
              You will pay in total
            </Text>
            <Text variant="title" tabular>
              {money(result.totalPayableMinor)}
            </Text>
            <Text color={result.extraPaidMinor > 0 ? t.expense : t.income} variant="bodyStrong">
              {result.extraPaidMinor > 0 ? `${money(result.extraPaidMinor)} more than the price` : 'Exactly the price'}
            </Text>
            <Text variant="caption" tone="muted">
              Instalment {money(result.emiMinor)} x {tenure}. Interest {money(result.totalInterestMinor)}, GST on interest {money(result.gstOnInterestMinor)}
              {fee ? `, fee ${money(fee)} + GST ${money(result.gstOnFeeMinor)}` : ''}.
            </Text>
          </Card>
          <Card>
            <Text variant="caption" tone="muted">
              Monthly burden
            </Text>
            <Text variant="headline" tabular>
              About {money(result.averageMonthlyMinor)} a month
            </Text>
            {result.incomeShare !== null && income ? (
              <>
                <Text>
                  That locks up {(result.incomeShare * 100).toFixed(1)}% of your usual monthly income of {money(income.averageMinor)} for {tenure} months.
                </Text>
                <ProgressBar value={result.incomeShare} color={result.incomeShare > 0.2 ? t.expense : t.primary} />
                <Text variant="caption" tone="muted">
                  Based on your income in the last {income.months} full month{income.months === 1 ? '' : 's'}.
                </Text>
              </>
            ) : (
              <Text variant="caption" tone="muted">
                Add your income as transactions to see what share of it this EMI uses.
              </Text>
            )}
          </Card>
        </>
      ) : (
        <Text variant="caption" tone="muted">
          Enter the price to see the real cost.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  field: { gap: space.xs + 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
