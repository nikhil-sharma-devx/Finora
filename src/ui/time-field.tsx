import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { formatTime, nowIstTime, type IsoTime } from '@/domain/dates';

import { Icon } from './icon';
import { Chip, Text } from './primitives';
import { radius, space, useTheme } from './theme';

/** "HH:MM" as a Date whose local clock reads the same, so the native picker shows the wall-clock time as is. */
function toDate(time: IsoTime): Date {
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

const toTime = (d: Date): IsoTime => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Time-of-day input (IST wall-clock) with a "Now" chip and the native time picker. */
export function TimeField({ label, value, onChange }: { label: string; value: IsoTime | null; onChange: (time: IsoTime | null) => void }) {
  const t = useTheme();
  const [iosOpen, setIosOpen] = useState(false);

  function open() {
    const current = toDate(value ?? nowIstTime());
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: current,
        mode: 'time',
        is24Hour: false,
        onChange: (event, date) => {
          if (event.type === 'set' && date) onChange(toTime(date));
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
        accessibilityLabel={`${label}: ${value ? formatTime(value) : 'not set'}. Change time`}
        onPress={open}
        style={({ pressed }) => [styles.box, { backgroundColor: t.surface, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
        <Icon name="clock" size={18} color={t.textMuted} />
        <Text variant="body" tone={value ? undefined : 'muted'} style={styles.flex}>
          {value ? `${formatTime(value)} IST` : 'No time'}
        </Text>
        <Icon name="chevron-down" size={18} color={t.textSubtle} />
      </Pressable>
      <View style={styles.chips}>
        <Chip label="Now" selected={false} onPress={() => onChange(nowIstTime())} />
        {value !== null && <Chip label="Clear" selected={false} onPress={() => onChange(null)} />}
      </View>
      {Platform.OS === 'ios' && iosOpen && (
        <DateTimePicker
          value={toDate(value ?? nowIstTime())}
          mode="time"
          display="spinner"
          onChange={(_e, date) => date && onChange(toTime(date))}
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
