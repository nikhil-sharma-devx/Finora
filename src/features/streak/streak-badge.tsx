/**
 * The streak chips sit on the home header next to the greeting: days in a row of logging, and days in a row
 * with no spending. Each only shows up at 2 days or more, so a brand-new user's screen doesn't start with a
 * "1-day streak" that feels hollow. They refresh whenever the data changes.
 */
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { onLocalChange } from '@/db/changes';
import { Icon, type IconName } from '@/ui/icon';
import { Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

import { computeNoSpendStreak } from './no-spend';
import { computeStreak } from './streak';

/** Shown at ≥2 days; below that the badge is noise, not reinforcement. */
const MIN_STREAK_TO_SHOW = 2;

export function StreakBadge() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [current, setCurrent] = useState(0);
  const [noSpend, setNoSpend] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      computeStreak(db)
        .then((s) => active && setCurrent(s.current))
        .catch(() => {});
      computeNoSpendStreak(db)
        .then((n) => active && setNoSpend(n))
        .catch(() => {});
    };
    refresh();
    const unsubscribe = onLocalChange(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db]);

  return (
    <>
      {current >= MIN_STREAK_TO_SHOW && (
        <Chip icon="sparkles" text={`${current}d`} label={`${current}-day logging streak`} color={t.primary} background={t.primarySoft} />
      )}
      {noSpend >= MIN_STREAK_TO_SHOW && (
        <Chip icon="piggy-bank" text={`${noSpend}d`} label={`${noSpend} days in a row without spending`} color={t.income} background={t.primarySoft} />
      )}
    </>
  );
}

function Chip({ icon, text, label, color, background }: { icon: IconName; text: string; label: string; color: string; background: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: background, borderColor: color }]} accessibilityLabel={label}>
      <Icon name={icon} size={12} color={color} />
      <Text variant="caption" color={color}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
