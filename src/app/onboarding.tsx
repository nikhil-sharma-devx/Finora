import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ACCOUNT_TYPES } from '@/domain/accounts';
import { SUPPORTED_CURRENCIES, type CurrencyCode } from '@/domain/money';
import type { AccountType } from '@/domain/types';
import { useSettings } from '@/features/settings/settings-context';
import { Icon, type IconName } from '@/ui/icon';
import { Button, IconBadge, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'receipt', title: 'Every rupee, in seconds', text: 'Log spending and income, or import your bank statements.' },
  { icon: 'credit-card', title: 'Never miss a card bill', text: 'Bill and due dates, amounts to pay, and reminders before they’re due.' },
  { icon: 'target', title: 'Stay on budget', text: 'Monthly limits with alerts at 80% and when you go over.' },
  { icon: 'shield-check', title: 'Private by design', text: 'Works offline. No ads, no trackers. Cloud backup only if you want it.' },
];

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  INR: '₹ Indian rupee',
  USD: '$ US dollar',
  EUR: '€ Euro',
  GBP: '£ British pound',
  AED: 'UAE dirham',
  SGD: 'Singapore dollar',
  CAD: 'Canadian dollar',
  AUD: 'Australian dollar',
};

export default function OnboardingScreen() {
  const t = useTheme();
  const { currency, setCurrency, setOnboarded } = useSettings();
  const [step, setStep] = useState(0);

  async function finish(accountType?: AccountType) {
    await setOnboarded();
    router.replace('/');
    if (accountType) router.push({ pathname: '/account-form', params: { type: accountType } });
  }

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: t.background }]}>
      <View style={styles.progress}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.progressDot, { backgroundColor: i <= step ? t.primary : t.border }]} />
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {step === 0 && (
          <>
            <View style={[styles.logo, { backgroundColor: t.primary }]}>
              <Text variant="display" color={t.onPrimary}>
                F
              </Text>
            </View>
            <Text variant="display">Welcome to Finora</Text>
            <Text tone="muted" style={styles.lead}>
              Your expenses, accounts and credit cards, all in one private app.
            </Text>
            <View style={styles.features}>
              {FEATURES.map((f) => (
                <View key={f.title} style={styles.feature}>
                  <IconBadge icon={f.icon} color={t.primary} size={44} />
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{f.title}</Text>
                    <Text variant="label" tone="muted">
                      {f.text}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        {step === 1 && (
          <>
            <Text variant="title">Choose your currency</Text>
            <Text tone="muted" style={styles.lead}>
              You can change this later in Settings.
            </Text>
            <View style={styles.options}>
              {SUPPORTED_CURRENCIES.map((code) => {
                const selected = code === currency;
                return (
                  <Pressable
                    key={code}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setCurrency(code)}
                    style={[styles.option, { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border }]}>
                    <Text variant="bodyStrong" style={styles.flex}>
                      {CURRENCY_LABELS[code]}
                    </Text>
                    {selected && <Icon name="check" size={20} color={t.primary} />}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {step === 2 && (
          <>
            <Text variant="title">Add your first account</Text>
            <Text tone="muted" style={styles.lead}>
              Add where your money is: a bank account, a credit card, or cash. You can add more anytime.
            </Text>
            <View style={styles.options}>
              {ACCOUNT_TYPES.map((a) => (
                <Pressable
                  key={a.type}
                  accessibilityRole="button"
                  onPress={() => finish(a.type)}
                  style={({ pressed }) => [styles.option, { backgroundColor: t.surface, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
                  <IconBadge icon={a.icon} color={a.color} size={40} />
                  <Text variant="bodyStrong" style={styles.flex}>
                    {a.label}
                  </Text>
                  <Icon name="chevron-right" size={18} color={t.textSubtle} />
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {step < 2 ? (
          <Button title={step === 0 ? 'Get started' : 'Continue'} onPress={() => setStep(step + 1)} />
        ) : (
          <Button title="Skip for now" variant="ghost" onPress={() => finish()} />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  progress: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.lg },
  progressDot: { flex: 1, height: 4, borderRadius: 2 },
  content: { padding: space.xl, gap: space.md, paddingTop: space.xxxl },
  logo: { width: 64, height: 64, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg },
  lead: { fontSize: 16, lineHeight: 23 },
  features: { gap: space.xl, marginTop: space.xl },
  feature: { flexDirection: 'row', gap: space.lg, alignItems: 'center' },
  options: { gap: space.sm, marginTop: space.lg },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5 },
  footer: { padding: space.xl, paddingTop: space.sm },
});
