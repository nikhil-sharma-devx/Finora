import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { addDays, todayIso, type IsoDate } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { Button, Chip, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { createFamilyGoal } from './family-repository';
import { monthlyNeeded, type FamilyGoalRole } from './family-logic';

export interface PlanOption {
  /** Name the goal starts with. */
  name: string;
  icon: string;
  color: string;
  /** A suggested date (festival goals). */
  date?: IsoDate;
}

/** Create a goal for a festival trip or a gift for your parents, and see the monthly amount it needs. */
export function GoalPlanSheet({ visible, onClose, role, title, options, hint }: { visible: boolean; onClose: () => void; role: FamilyGoalRole; title: string; options: readonly PlanOption[]; hint: string }) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {visible && <PlanForm onClose={onClose} role={role} options={options} hint={hint} />}
    </Sheet>
  );
}

function PlanForm({ onClose, role, options, hint }: { onClose: () => void; role: FamilyGoalRole; options: readonly PlanOption[]; hint: string }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [picked, setPicked] = useState(0);
  const [name, setName] = useState(options[0].name);
  const [targetText, setTargetText] = useState('');
  const [date, setDate] = useState<IsoDate>(options[0].date ?? addDays(todayIso(), 180));
  const [saving, setSaving] = useState(false);

  const target = parseAmountToMinor(targetText);
  const perMonth = target ? monthlyNeeded({ targetMinor: target, savedMinor: 0, targetDate: date }, todayIso()) : null;
  const valid = name.trim() !== '' && target !== null && target > 0 && date > todayIso();

  function choose(i: number) {
    setPicked(i);
    setName(options[i].name);
    if (options[i].date) setDate(options[i].date);
  }

  async function create() {
    if (!valid) return;
    setSaving(true);
    try {
      const option = options[picked];
      await createFamilyGoal(db, role, { name: name.trim(), icon: option.icon, color: option.color, targetMinor: target!, targetDate: date, savedMinor: 0 });
      toast({ message: 'Goal created' });
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not create', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <View style={styles.wrap}>
        {options.map((o, i) => (
          <Chip key={o.name} label={o.name} selected={picked === i} onPress={() => choose(i)} />
        ))}
      </View>
      <TextField label="Goal" value={name} onChangeText={setName} maxLength={60} />
      <TextField label="How much" large prefix={currencySymbol(currency)} value={targetText} onChangeText={setTargetText} keyboardType="decimal-pad" placeholder="0" />
      <DateField label="Reach it by" value={date} onChange={setDate} quickPicks={false} />
      <Text variant="caption" tone="muted">
        {hint}
      </Text>
      {perMonth !== null && target !== null && date > todayIso() && (
        <Text variant="bodyStrong" tabular>
          Save {money(perMonth, currency)} a month to get there.
        </Text>
      )}
      <Button title="Create goal" onPress={() => void create()} disabled={!valid} loading={saving} />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
