import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useIsWide } from '@/ui/layout';
import { Text } from '@/ui/primitives';
import { fonts, radius, space, useTheme } from '@/ui/theme';

/** A pushed screen's header, styled like the app's other header screens (works with or without a layout entry). */
export function ScreenTitle({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: t.background },
        headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 },
        headerTintColor: t.text,
      }}
    />
  );
}

/** Two columns on tablets, one stacked column on phones. */
export function Columns({ left, right }: { left: ReactNode; right: ReactNode }) {
  const wide = useIsWide();
  return (
    <View style={wide ? styles.row : styles.stack}>
      <View style={wide ? styles.column : styles.stack}>{left}</View>
      <View style={wide ? styles.column : styles.stack}>{right}</View>
    </View>
  );
}

/** A small labelled figure, as used in stat grids. */
export function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: 'income' | 'expense' | 'warning'; hint?: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="headline" tone={tone} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint && (
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {hint}
        </Text>
      )}
    </View>
  );
}

/** Tiny bar chart for trends: one bar per value, the last one highlighted. */
export function Sparkbars({ values, color, height = 28, highlightLast = true }: { values: readonly number[]; color: string; height?: number; highlightLast?: boolean }) {
  const t = useTheme();
  const max = Math.max(1, ...values);
  return (
    <View style={[styles.spark, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {values.map((v, i) => (
        <View
          key={i}
          style={[
            styles.sparkBar,
            {
              height: Math.max((v / max) * height, v > 0 ? 2 : 1),
              backgroundColor: highlightLast && i === values.length - 1 ? color : v > 0 ? `${color}66` : t.border,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** A horizontal meter with a target marker (e.g. 50% for needs). */
export function TargetMeter({ value, target, color }: { value: number; target: number; color: string }) {
  const t = useTheme();
  const clamped = Math.min(Math.max(value, 0), 1);
  return (
    <View style={[styles.meter, { backgroundColor: t.surfaceAlt }]}>
      <View style={[styles.meterFill, { width: `${clamped * 100}%`, backgroundColor: color }]} />
      <View style={[styles.meterTarget, { left: `${Math.min(target, 1) * 100}%`, backgroundColor: t.text }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  column: { flex: 1, gap: space.lg, minWidth: 0 },
  stack: { gap: space.lg },
  stat: { gap: 2, flexBasis: '46%', flexGrow: 1 },
  spark: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  sparkBar: { width: 6, borderRadius: 2 },
  meter: { height: 8, borderRadius: radius.pill, overflow: 'visible', justifyContent: 'center' },
  meterFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: radius.pill },
  meterTarget: { position: 'absolute', width: 2, height: 14, top: -3, borderRadius: 1, opacity: 0.6 },
});
