/**
 * Pure helpers for the home-screen widget: what it shows and how it looks.
 * Kept free of the widget library so they can be unit-tested.
 */
import { formatMinor, isCurrencyCode, type CurrencyCode } from '@/domain/money';
import { MASKED_AMOUNT } from '@/features/privacy/privacy';
import { palettes, type Palette } from '@/ui/theme';

/** Must match the `name` in the app.json plugin entry. */
export const FINORA_WIDGET_NAME = 'FinoraSummary';

/** Opens the new-transaction screen (Expo Router route `/transaction`). */
export const ADD_TRANSACTION_URI = 'finora://transaction';
/** Opens home with the quick-cash sheet — a one-tap ₹ entry without leaving home. */
export const QUICK_CASH_URI = 'finora://quick-cash';
/** Clones the last non-transfer entry with today's date and shows an Undo toast. */
export const QUICK_REPEAT_URI = 'finora://quick-repeat';
/** Opens the full transaction form pre-switched to Income. */
export const QUICK_INCOME_URI = 'finora://transaction?kind=income';

/** Widgets at least this tall (dp) get the two-row layout; shorter ones fit on one row. */
export const TALL_WIDGET_MIN_HEIGHT_DP = 110;

export interface WidgetFigures {
  spentTodayMinor: number;
  spentThisMonthMinor: number;
}

export interface WidgetContent {
  today: string;
  month: string;
  /** Read out by screen readers; never contains amounts while they are hidden. */
  accessibilityLabel: string;
}

export function currencyOrDefault(saved: string | null): CurrencyCode {
  return saved && isCurrencyCode(saved) ? saved : 'INR';
}

/**
 * An amount for the widget's small space: whole units ("₹1,240" rather than
 * "₹1,240.00"), rounded half away from zero, or the privacy mask.
 */
export function formatWidgetAmount(minor: number, currency: CurrencyCode, hidden: boolean): string {
  if (hidden) return MASKED_AMOUNT;
  const wholeMinor = Math.sign(minor) * Math.round(Math.abs(minor) / 100) * 100;
  return formatMinor(wholeMinor, currency).replace(/\.00$/, '');
}

/** The widget's texts; `figures` is null when the data could not be read. */
export function buildWidgetContent(figures: WidgetFigures | null, currency: CurrencyCode, hidden: boolean): WidgetContent {
  if (!figures) {
    return { today: '—', month: '—', accessibilityLabel: 'Finora. Open the app to see your spending.' };
  }
  const today = formatWidgetAmount(figures.spentTodayMinor, currency, hidden);
  const month = formatWidgetAmount(figures.spentThisMonthMinor, currency, hidden);
  return {
    today,
    month,
    accessibilityLabel: hidden ? 'Finora. Amounts hidden.' : `Finora. Spent today ${today}. This month ${month}.`,
  };
}

export function isTallWidget(heightDp: number): boolean {
  return heightDp >= TALL_WIDGET_MIN_HEIGHT_DP;
}

/** The subset of the app palette the widget uses. */
export type WidgetColors = Pick<Palette, 'surface' | 'border' | 'text' | 'textMuted' | 'primary' | 'onPrimary'>;

/** Colours for the widget, from the app's default (teal) palettes. */
export function widgetColors(scheme: 'light' | 'dark'): WidgetColors {
  const p = palettes[scheme];
  return {
    surface: p.surface,
    border: p.border,
    text: p.text,
    textMuted: p.textMuted,
    primary: p.primary,
    onPrimary: p.onPrimary,
  };
}
