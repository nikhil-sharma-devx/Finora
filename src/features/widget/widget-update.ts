/**
 * Redraws the home-screen widget with fresh figures while the app runs.
 *
 * The widget library throws as soon as it is imported when its native module
 * is missing (Expo Go, a build made before it was added), so it is loaded
 * lazily here and every failure is swallowed: the widget is a nicety and
 * must never break the app.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { FINORA_WIDGET_NAME } from './widget-format';

type WidgetLibrary = typeof import('react-native-android-widget');
type WidgetRender = typeof import('./widget-render');

let modules: { lib: WidgetLibrary; render: WidgetRender } | null | undefined;

function loadModules(): { lib: WidgetLibrary; render: WidgetRender } | null {
  if (modules !== undefined) return modules;
  if (Platform.OS !== 'android') {
    modules = null;
    return modules;
  }
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    modules = {
      lib: require('react-native-android-widget') as WidgetLibrary,
      render: require('./widget-render') as WidgetRender,
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    modules = null;
  }
  return modules;
}

/** True when this build can draw the widget (Android with the native module linked). */
export function isWidgetSupported(): boolean {
  return loadModules() !== null;
}

/**
 * Redraws every placed Finora widget. Pass the app's database connection when
 * one is at hand; without it a short-lived connection of its own is used.
 * Does nothing when no widget is on the home screen. Never throws.
 */
export async function requestFinoraWidgetUpdate(db?: SQLiteDatabase): Promise<void> {
  const loaded = loadModules();
  if (!loaded) return;
  try {
    const { lib, render } = loaded;
    // Skip the database read when no widget is placed.
    if ((await lib.getWidgetInfo(FINORA_WIDGET_NAME)).length === 0) return;
    const content = db ? await render.loadWidgetContent(db) : await render.loadWidgetContentStandalone();
    await lib.requestWidgetUpdate({
      widgetName: FINORA_WIDGET_NAME,
      renderWidget: (info) => render.renderFinoraWidget(content, info.height),
    });
  } catch (e) {
    console.warn('Widget: update failed', e);
  }
}
