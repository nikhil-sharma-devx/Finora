/**
 * Finora's core UI components. Screens compose these instead of styling raw
 * React Native views, so the whole app shares one visual language.
 */
import * as Haptics from 'expo-haptics';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  Text as RNText,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatMinor, type CurrencyCode } from '@/domain/money';
import type { TxKind } from '@/domain/types';
import { MASKED_AMOUNT, usePrivacy } from '@/features/privacy/privacy';

import { withAlpha } from './color';
import { Icon, type IconName } from './icon';
import { KeyboardView } from './keyboard-view';
import { MAX_CONTENT_WIDTH, useIsWide } from './layout';
import { usePullRefresh } from './pull-refresh';
import { elevation, fonts, radius, space, TAB_BAR_INSET, type, useTheme, type TextVariant } from './theme';

// ---------------------------------------------------------------- text

export function Text({
  variant = 'body',
  tone = 'default',
  color,
  tabular,
  center,
  style,
  ...rest
}: TextProps & {
  variant?: TextVariant;
  tone?: 'default' | 'muted' | 'subtle' | 'primary' | 'expense' | 'income' | 'warning' | 'inverse';
  color?: string;
  tabular?: boolean;
  center?: boolean;
}) {
  const t = useTheme();
  const toneColor = {
    default: t.text,
    muted: t.textMuted,
    subtle: t.textSubtle,
    primary: t.primary,
    expense: t.expense,
    income: t.income,
    warning: t.warning,
    inverse: t.onPrimary,
  }[tone];
  return (
    <RNText
      style={[
        type[variant],
        { color: color ?? toneColor },
        tabular && styles.tabular,
        center && styles.center,
        style as StyleProp<TextStyle>,
      ]}
      {...rest}
    />
  );
}

/**
 * A money amount. Expenses get a minus, income a plus and green, transfers
 * stay neutral. Shows a mask instead while privacy mode hides amounts.
 */
export function Money({
  minor,
  currency,
  kind,
  variant = 'bodyStrong',
  color,
  signed = true,
}: {
  minor: number;
  currency: CurrencyCode;
  kind?: TxKind;
  variant?: TextVariant;
  color?: string;
  signed?: boolean;
}) {
  const t = useTheme();
  const { hidden } = usePrivacy();
  const tint = color ?? (kind === 'expense' ? t.text : kind === 'income' ? t.income : t.text);
  if (hidden) {
    return (
      <Text variant={variant} color={tint} tabular numberOfLines={1} accessibilityLabel="Amount hidden">
        {MASKED_AMOUNT}
      </Text>
    );
  }
  const sign = !signed || !kind || kind === 'transfer' ? (minor < 0 ? '−' : '') : kind === 'expense' ? '−' : '+';
  return (
    <Text variant={variant} color={tint} tabular numberOfLines={1}>
      {sign}
      {formatMinor(Math.abs(minor), currency)}
    </Text>
  );
}

// ---------------------------------------------------------------- layout

export function Screen({
  children,
  scroll = true,
  tabBar = false,
  edges = ['top'],
  contentStyle,
  refreshControl,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** Leave room for the bottom tab bar. */
  tabBar?: boolean;
  edges?: ('top' | 'bottom')[];
  contentStyle?: StyleProp<ViewStyle>;
  refreshControl?: React.ComponentProps<typeof Animated.ScrollView>['refreshControl'];
}) {
  const t = useTheme();
  const wide = useIsWide();
  // Every scrolling screen can be pulled down to sync and reload, unless it brings its own refresh control.
  const pullRefresh = usePullRefresh();
  const padding = { paddingBottom: (tabBar ? TAB_BAR_INSET : 0) + space.huge * 2 };
  // On tablets and wide windows the content is centred in a readable column.
  const column = wide && styles.wideColumn;
  const bareColumn = wide && styles.wideColumnBare;
  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: t.background }]}>
      {scroll ? (
        <KeyboardView style={styles.flex}>
          <Animated.ScrollView
            contentContainerStyle={[styles.screenContent, padding, column, contentStyle]}
            keyboardShouldPersistTaps="handled"
            refreshControl={refreshControl ?? pullRefresh}>
            {children}
          </Animated.ScrollView>
        </KeyboardView>
      ) : (
        <View style={[styles.flex, bareColumn, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        {subtitle && <Text variant="caption" tone="muted">{subtitle}</Text>}
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

export function Card({
  children,
  style,
  padded = true,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const base = [styles.card, padded && styles.cardPadded, { backgroundColor: t.surface, borderColor: t.border }, elevation.card, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <Text variant="overline" tone="muted" style={styles.flex}>
        {title}
      </Text>
      {action && onAction && (
        <Pressable accessibilityRole="button" hitSlop={10} onPress={onAction}>
          <Text variant="label" tone="primary">
            {action}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: inset }} />;
}

// ---------------------------------------------------------------- icons & badges

export function IconBadge({ icon, color, size = 40, soft = true }: { icon: IconName | string; color: string; size?: number; soft?: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        alignItems: 'center',
        justifyContent: 'center',
        // ~12% tint of the colour; non-hex colours cannot be tinted in JS, so they get a neutral fill.
        backgroundColor: soft ? withAlpha(color, 0.12, t.surfaceAlt) : color,
      }}>
      <Icon name={icon} size={size * 0.5} color={soft ? color : '#FFFFFF'} />
    </View>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  variant = 'soft',
  size = 40,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  variant?: 'soft' | 'plain' | 'primary';
  size?: number;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : variant === 'soft' ? t.surfaceAlt : 'transparent';
  const fg = variant === 'primary' ? t.onPrimary : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg },
        pressed && { opacity: 0.7 },
      ]}>
      <Icon name={icon} size={size * 0.48} color={fg} />
    </Pressable>
  );
}

// ---------------------------------------------------------------- controls

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  loading = false,
  size = 'lg',
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const bg = { primary: t.primary, secondary: t.surfaceAlt, ghost: 'transparent', danger: t.expenseSoft }[variant];
  const fg = { primary: t.onPrimary, secondary: t.text, ghost: t.primary, danger: t.expense }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={() => {
        if (variant === 'primary') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { minHeight: size === 'lg' ? 52 : 42, backgroundColor: bg, opacity: inactive ? 0.45 : pressed ? 0.85 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={18} color={fg} />}
          <Text variant="bodyStrong" color={fg}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  color,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName | string;
  color?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={[
        styles.chip,
        { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border },
      ]}>
      {icon && <Icon name={icon} size={15} color={color ?? (selected ? t.primary : t.textMuted)} />}
      <Text variant="label" color={selected ? t.primary : t.text}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string; color?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: t.surfaceAlt }]} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onChange(o.value);
            }}
            style={[styles.segmentItem, selected && [{ backgroundColor: t.surface }, elevation.card]]}>
            <Text variant="label" color={selected ? (o.color ?? t.text) : t.textMuted}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function TextField({
  label,
  helper,
  error,
  prefix,
  large,
  style,
  ...input
}: TextInputProps & { label?: string; helper?: string; error?: string | null; prefix?: string; large?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      {label && (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      )}
      <View
        style={[
          styles.inputBox,
          { backgroundColor: t.surface, borderColor: error ? t.expense : t.border },
          large && styles.inputBoxLarge,
        ]}>
        {prefix && (
          <Text variant={large ? 'title' : 'body'} tone="muted">
            {prefix}
          </Text>
        )}
        <TextInput
          placeholderTextColor={t.textSubtle}
          style={[styles.input, large ? styles.inputLarge : null, { color: t.text }, style]}
          accessibilityLabel={input.accessibilityLabel ?? label}
          {...input}
        />
      </View>
      {error ? (
        <Text variant="caption" tone="expense">
          {error}
        </Text>
      ) : helper ? (
        <Text variant="caption" tone="subtle">
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- lists

export function ListRow({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron,
  destructive,
}: {
  title: string;
  subtitle?: string | null;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
}) {
  const t = useTheme();
  const content = (
    <>
      {left}
      <View style={styles.rowText}>
        <Text variant="bodyStrong" numberOfLines={1} color={destructive ? t.expense : undefined}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron && <Icon name="chevron-right" size={18} color={t.textSubtle} />}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {content}
    </Pressable>
  );
}

// ---------------------------------------------------------------- feedback

export function ProgressBar({ value, color, height = 6 }: { value: number; color?: string; height?: number }) {
  const t = useTheme();
  const clamped = Math.max(0, Math.min(value, 1));
  return (
    <View style={{ height, borderRadius: height, backgroundColor: t.surfaceAlt, overflow: 'hidden' }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}>
      <View style={{ width: `${clamped * 100}%`, height, borderRadius: height, backgroundColor: color ?? t.primary }} />
    </View>
  );
}

export function Pill({ label, tone }: { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }) {
  const t = useTheme();
  const [fg, bg] = {
    success: [t.income, t.incomeSoft],
    warning: [t.warning, t.warningSoft],
    danger: [t.expense, t.expenseSoft],
    neutral: [t.textMuted, t.surfaceAlt],
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text variant="caption" color={fg} style={{ fontFamily: fonts.semibold }}>
        {label}
      </Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
  onAction,
}: {
  icon: IconName;
  title: string;
  message: string;
  action?: string;
  onAction?: () => void;
}) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name={icon} size={26} color={t.primary} />
      </View>
      <Text variant="headline" center>
        {title}
      </Text>
      <Text tone="muted" center>
        {message}
      </Text>
      {action && onAction && <Button title={action} onPress={onAction} size="md" style={styles.emptyAction} />}
    </View>
  );
}

/** Pulsing placeholder shown while data loads. */
export function Skeleton({ height = 16, width = '100%', radius: r = radius.sm }: { height?: number; width?: number | `${number}%`; radius?: number }) {
  const t = useTheme();
  const [opacity] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={{ height, width, borderRadius: r, backgroundColor: t.surfaceAlt, opacity }} />;
}

/** Floating round "+" button above the tab bar. */
export function Fab({ onPress, label, icon = 'plus' }: { onPress: () => void; label: string; icon?: IconName }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        elevation.raised,
        { backgroundColor: t.primary, bottom: TAB_BAR_INSET + space.lg, transform: [{ scale: pressed ? 0.95 : 1 }] },
      ]}>
      <Icon name={icon} size={26} color={t.onPrimary} strokeWidth={2.4} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
  screenContent: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.lg },
  wideColumnBare: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  wideColumn: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', paddingHorizontal: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.sm, minHeight: 48 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, gap: space.md },
  cardPadded: { padding: space.lg },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm, marginBottom: -space.xs },
  button: { flexDirection: 'row', gap: space.sm, borderRadius: radius.md, paddingHorizontal: space.xl, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 3 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: space.sm + 1, borderRadius: radius.sm + 1 },
  field: { gap: space.xs + 2 },
  inputBox: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md + 2, minHeight: 50 },
  inputBoxLarge: { minHeight: 72, paddingHorizontal: space.lg },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16, paddingVertical: space.md },
  inputLarge: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, minHeight: 56 },
  rowText: { flex: 1, gap: 2 },
  pill: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxxl, paddingHorizontal: space.lg },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  emptyAction: { marginTop: space.sm, alignSelf: 'center' },
  fab: { position: 'absolute', right: space.xl, width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
});
