import { router, Stack, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { canDecide, decideLabel, type CooldownItem } from '@/features/cooldown/cooldown';
import { addCooldownItem, deleteCooldownItem, listCooldownItems, resolveCooldownItem, savedByWaiting } from '@/features/cooldown/repository';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconBadge, IconButton, Screen, SectionHeader, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function CooldownScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const [adding, setAdding] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // The "Decide in 18h" labels and the unlock moment follow the clock while the screen is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const { data } = useLiveQuery(async (database) => ({ items: await listCooldownItems(database), saved: await savedByWaiting(database) }), []);
  const waiting = data?.items.filter((i) => i.status === 'waiting') ?? [];
  const done = data?.items.filter((i) => i.status !== 'waiting') ?? [];

  async function bought(item: CooldownItem) {
    await resolveCooldownItem(db, item.id, 'bought');
    router.push({ pathname: '/transaction', params: { amount: minorToPlain(item.amountMinor), note: item.name } } as Href);
  }

  async function skip(item: CooldownItem) {
    await resolveCooldownItem(db, item.id, 'skipped');
    toast({ message: `Skipped ${item.name}. ${money(item.amountMinor)} stays with you.` });
  }

  function remove(item: CooldownItem) {
    Alert.alert(`Remove ${item.name}?`, 'It will not count towards what you saved by waiting.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void deleteCooldownItem(db, item.id) },
    ]);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Think it over' }} />
      <Text tone="muted">Want something you do not need today? Add it here. After 24 hours Finora asks if you still want it.</Text>

      <Card>
        <Text variant="caption" tone="muted">
          Saved by waiting
        </Text>
        <Text variant="headline" tabular color={t.income}>
          {money(data?.saved ?? 0)}
        </Text>
      </Card>

      <Button title="I want to buy something" icon="hourglass" onPress={() => setAdding(true)} />

      <SectionHeader title="Waiting" />
      {data && waiting.length === 0 ? (
        <EmptyState icon="hourglass" title="Nothing waiting" message="When an impulse hits, add it here first and decide tomorrow." />
      ) : (
        <Card padded={false} style={styles.list}>
          {waiting.map((item, i) => {
            const ready = canDecide(now, item.wantedAt);
            return (
              <View key={item.id}>
                {i > 0 && <Divider />}
                <View style={styles.item}>
                  <View style={styles.itemHead}>
                    <IconBadge icon={ready ? 'circle-check' : 'timer'} color={ready ? t.income : t.warning} size={36} />
                    <View style={styles.flex}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text variant="caption" tone={ready ? 'income' : 'muted'}>
                        {decideLabel(now, item.wantedAt)}
                        {item.note ? ` · ${item.note}` : ''}
                      </Text>
                    </View>
                    <Text variant="bodyStrong" tabular>
                      {money(item.amountMinor)}
                    </Text>
                    <IconButton icon="x" label={`Remove ${item.name}`} variant="plain" size={32} onPress={() => remove(item)} />
                  </View>
                  {ready && (
                    <View style={styles.actions}>
                      <Button title="Skip it" variant="secondary" size="md" onPress={() => void skip(item)} style={styles.flex} />
                      <Button title="Bought it" size="md" onPress={() => void bought(item)} style={styles.flex} />
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </Card>
      )}

      {done.length > 0 && (
        <>
          <SectionHeader title="Decided" />
          <Card padded={false} style={styles.list}>
            {done.map((item, i) => (
              <View key={item.id}>
                {i > 0 && <Divider />}
                <View style={[styles.item, styles.itemHead]}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text variant="caption" tone={item.status === 'skipped' ? 'income' : 'muted'}>
                      {item.status === 'skipped' ? 'Skipped, saved' : 'Bought'}
                    </Text>
                  </View>
                  <Text variant="bodyStrong" tabular>
                    {money(item.amountMinor)}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      )}

      <Sheet visible={adding} title="I want to buy" onClose={() => setAdding(false)}>
        {adding && <AddForm currencySymbol={currencySymbol(currency)} onDone={() => setAdding(false)} />}
      </Sheet>
    </Screen>
  );
}

function AddForm({ currencySymbol: symbol, onDone }: { currencySymbol: string; onDone: () => void }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const amount = parseAmountToMinor(amountText);
  const valid = name.trim() !== '' && amount !== null && amount > 0;

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await addCooldownItem(db, { name, amountMinor: amount!, note });
      toast({ message: 'Locked for 24 hours. Sleep on it.', tone: 'info' });
      onDone();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not add', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <TextField label="What do you want?" value={name} onChangeText={setName} placeholder="e.g. Headphones" maxLength={60} autoFocus />
      <TextField label="Price" value={amountText} onChangeText={setAmountText} prefix={symbol} keyboardType="decimal-pad" placeholder="0" />
      <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. on sale till Sunday" maxLength={100} />
      <Button title="Lock for 24 hours" onPress={() => void save()} disabled={!valid} loading={saving} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, gap: 0 },
  item: { paddingVertical: space.md, gap: space.md },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  actions: { flexDirection: 'row', gap: space.sm },
});
