/**
 * Reads the widget's figures from the database and renders it. Imports the
 * widget library, which needs its native module: load this module only on
 * Android builds that include react-native-android-widget (see widget-update
 * and register-widget).
 */
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { WidgetRepresentation, WidgetTaskHandler } from 'react-native-android-widget';

import { DATABASE_NAME } from '@/db/migrations';
import { getSetting } from '@/db/repository';
import { todayIso } from '@/domain/dates';
import { loadDigestFigures } from '@/features/digest/digest-data';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';
import { CURRENCY_SETTING_KEY } from '@/features/settings/setting-keys';

import { FinoraWidget } from './finora-widget';
import { buildWidgetContent, currencyOrDefault, type WidgetContent } from './widget-format';
import { loadPeriodStartDay } from '@/features/settings/period-setting';

/** Today's and this month's spending, ready to show. "Today" is read now, so a refresh after midnight starts a new day. */
export async function loadWidgetContent(db: SQLiteDatabase): Promise<WidgetContent> {
  const [figures, savedCurrency, hidden] = await Promise.all([
    loadDigestFigures(db, todayIso()),
    getSetting(db, CURRENCY_SETTING_KEY),
    isPrivacyModeOn(db),
  ]);
  return buildWidgetContent(figures, currencyOrDefault(savedCurrency), hidden);
}

/**
 * Loads the content on a connection of its own (closed afterwards), for use
 * when the app's connection is not available, e.g. a headless widget task.
 * Never throws: on failure the widget shows placeholders.
 */
export async function loadWidgetContentStandalone(): Promise<WidgetContent> {
  try {
    // useNewConnection: expo-sqlite shares connections by name, and closing a shared one would close the app's.
    const db = await openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
    try {
      await loadPeriodStartDay(db);
      return await loadWidgetContent(db);
    } finally {
      await db.closeAsync().catch(() => {});
    }
  } catch (e) {
    console.warn('Widget: could not read figures', e);
    return buildWidgetContent(null, 'INR', false);
  }
}

/** Light and dark versions; the launcher picks one from the system theme. */
export function renderFinoraWidget(content: WidgetContent, heightDp: number): WidgetRepresentation {
  return {
    light: <FinoraWidget content={content} scheme="light" heightDp={heightDp} />,
    dark: <FinoraWidget content={content} scheme="dark" heightDp={heightDp} />,
  };
}

/**
 * Runs headless when the widget is added, resized, or due for its periodic
 * update (updatePeriodMillis). Clicks use OPEN_APP / OPEN_URI, which the
 * library handles natively, so they need nothing here.
 */
export const finoraWidgetTaskHandler: WidgetTaskHandler = async ({ widgetAction, widgetInfo, renderWidget }) => {
  switch (widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const content = await loadWidgetContentStandalone();
      renderWidget(renderFinoraWidget(content, widgetInfo.height));
      break;
    }
    default:
      break;
  }
};
