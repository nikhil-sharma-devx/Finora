import NativeCapture, { type CapturedNotification } from './src/FinoraNotificationCaptureModule';

export type { CapturedNotification };

/** True when the native module is in this build (Android development or release build). */
export function isCaptureAvailable(): boolean {
  return NativeCapture !== null;
}

/** Whether the user has turned on notification access for Finora. */
export function isPermissionGranted(): boolean {
  try {
    return NativeCapture?.isPermissionGranted() ?? false;
  } catch {
    return false;
  }
}

/** Opens Android's notification access settings (Finora's own switch on Android 11+). */
export function openPermissionSettings(): void {
  NativeCapture?.openPermissionSettings();
}

/** Takes every notification queued since the last drain; the native queue is then empty. */
export function drainPending(): CapturedNotification[] {
  try {
    return NativeCapture?.drainPending() ?? [];
  } catch {
    return [];
  }
}

/** Called for each new notification while the app is running (it is also queued for drainPending). */
export function addNotificationListener(listener: (item: CapturedNotification) => void): { remove: () => void } {
  if (!NativeCapture) return { remove: () => {} };
  return NativeCapture.addListener('onNotification', listener);
}
