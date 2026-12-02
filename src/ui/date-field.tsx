import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { addDays, formatDay, todayIso, toIsoDate, type IsoDate } from '@/domain/dates';

import { Icon } from './icon';
import { Chip, Text } from './primitives';
import { radius, space, useTheme } from './theme';

function toDate(iso: IsoDate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Date input with quick "Today / Yesterday" chips and the native calendar picker. */
export function DateField({
  label,
  value,
  onChange,
  maximumDate,
  quickPicks = true,
}: {
  label: string;
  value: IsoDate;
  onChange: (date: IsoDate) => void;
  maximumDate?: IsoDate;
  quickPicks?: boolean;
}) {
  const t = useTheme();
  const [iosOpen, setIosOpen] = useState(false);
  const today = todayIso();

  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: toDate(value),
        mode: 'date',
        maximumDate: maximumDate ? toDate(maximumDate) : undefined,
        onChange: (event, date) => {
          if (event.type === 'set' && date) onChange(toIsoDate(date));
        },
      });
    } else {
      setIosOpen((v) => !v);
    }
  }

  return (
    <View style={styles.field}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${formatDay(value)}. Change date`}
        onPress={open}
        style={({ pressed }) => [styles.box, { backgroundColor: t.surface, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
        <Icon name="calendar" size={18} color={t.textMuted} />
        <Text variant="body" style={styles.flex}>
          {formatDay(value)}
        </Text>
        <Icon name="chevron-down" size={18} color={t.textSubtle} />
      </Pressable>
      {quickPicks && (
        <View style={styles.chips}>
          <Chip label="Today" selected={value === today} onPress={() => onChange(today)} />
          <Chip label="Yesterday" selected={value === addDays(today, -1)} onPress={() => onChange(addDays(today, -1))} />
        </View>
      )}
      {Platform.OS === 'ios' && iosOpen && (
        <DateTimePicker
          value={toDate(value)}
          mode="date"
          display="inline"
          maximumDate={maximumDate ? toDate(maximumDate) : undefined}
          onChange={(_e, date) => date && onChange(toIsoDate(date))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs + 2 },
  flex: { flex: 1 },
  box: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md + 2, minHeight: 50 },
  chips: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
});
