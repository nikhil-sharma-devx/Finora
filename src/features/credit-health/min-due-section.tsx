import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { accountLabel } from '@/domain/accounts';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Card, Chip, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import type { CardHealth } from './credit-health-data';
import { DEFAULT_APR, describeDuration, minimumOnlyCost } from './min-due';

export function MinDueSection({ cards }: { cards: CardHealth[] }) {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [balanceText, setBalanceText] = useState('');
  const [aprText, setAprText] = useState(String(DEFAULT_APR * 100));
  const [firstMinMinor, setFirstMinMinor] = useState<number | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const balanceMinor = parseAmountToMinor(balanceText);
  const apr = Number(aprText);
  const aprValid = aprText.trim() !== '' && Number.isFinite(apr) && apr >= 0 && apr <= 100;

  const result = useMemo(
    () => (balanceMinor && balanceMinor > 0 && aprValid ? minimumOnlyCost({ balanceMinor, apr: apr / 100, firstMinDueMinor: firstMinMinor }) : null),
    [balanceMinor, aprValid, apr, firstMinMinor],
  );

  function pick(item: CardHealth) {
    const bill = item.bill;
    const remaining = bill ? Math.max(bill.totalDueMinor - bill.paidMinor, 0) : 0;
    const balance = remaining > 0 ? remaining : item.utilization.usedMinor;
    setPickedId(item.card.id);
    setBalanceText(balance > 0 ? minorToPlain(balance) : '');
    setFirstMinMinor(remaining > 0 && bill?.minDueMinor ? bill.minDueMinor : null);
  }

  return (
    <View style={styles.stack}>
      <Text tone="muted">
        Paying only the minimum feels safe, but the bank charges interest on the rest every month. See what it really costs.
      </Text>

      {cards.length > 0 && (
        <View style={styles.chips}>
          {cards.map((c) => (
            <Chip key={c.card.id} label={accountLabel(c.card)} selected={pickedId === c.card.id} onPress={() => pick(c)} />
          ))}
        </View>
      )}

      <TextField
        label="Amount you owe"
        large
        prefix={currencySymbol(currency)}
        value={balanceText}
        onChangeText={(v) => {
          setBalanceText(v);
          setPickedId(null);
          setFirstMinMinor(null);
        }}
        placeholder="0"
        keyboardType="decimal-pad"
      />
      <TextField
        label="Yearly interest on your card (%)"
        value={aprText}
        onChangeText={setAprText}
        keyboardType="decimal-pad"
        helper="Most Indian cards charge 36 to 42%. Check your card's terms."
        error={aprText !== '' && !aprValid ? 'Enter a number from 0 to 100.' : null}
      />

      {result ? (
        <>
          <Card>
            <Text variant="caption" tone="muted">
              If you pay only the minimum every month
            </Text>
            <Text variant="title" tone="expense" tabular>
              {money(result.totalInterestMinor)} extra
            </Text>
            <Text>
              You would pay {money(result.totalPaidMinor)} in total and stay in debt for {result.capped ? 'over 50 years' : describeDuration(result.months)}, if you
              spend nothing more on the card.
            </Text>
            <Text variant="caption" tone="muted">
              Interest added after the first month alone: {money(result.firstMonthInterestMinor)}.
            </Text>
          </Card>
          <Card>
            <Text variant="caption" tone="muted">
              If you pay the full amount by the due date
            </Text>
            <Text variant="title" color={t.income} tabular>
              {money(0)} interest
            </Text>
            <Text>You pay {money(balanceMinor ?? 0)} and the debt is gone. That is the whole trick.</Text>
          </Card>
          <Text variant="caption" tone="muted">
            An estimate with a minimum of 5% of the balance (at least ₹200). Your bank&apos;s numbers will differ a little.
          </Text>
        </>
      ) : (
        <Text variant="caption" tone="muted">
          Enter the amount you owe to see the cost.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
