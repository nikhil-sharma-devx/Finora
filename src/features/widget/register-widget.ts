/**
 * Registers the home-screen widget's headless task handler. Android starts
 * the JS bundle headless (no screens mount) to draw the widget, so this must
 * be imported for its side effect from the app's entry file, before
 * `expo-router/entry`; importing it from a route or layout is too late.
 *
 * Does nothing off Android or when the native module is missing (Expo Go,
 * a build made before the library was added).
 */
import { Platform } from 'react-native';

if (Platform.OS === 'android') {
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
    const { finoraWidgetTaskHandler } = require('./widget-render') as typeof import('./widget-render');
    /* eslint-enable @typescript-eslint/no-require-imports */
    registerWidgetTaskHandler(finoraWidgetTaskHandler);
  } catch (e) {
    console.warn('Widget: task handler not registered', e);
  }
}
