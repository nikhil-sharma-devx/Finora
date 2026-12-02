import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { isCaptureAvailable, isPermissionGranted, openPermissionSettings } from '../../../modules/finora-notification-capture';

export interface CapturePermission {
  /** False on iOS, web and builds without the native module. */
  available: boolean;
  granted: boolean;
  openSettings: () => void;
}

/** Notification access for auto-capture, re-checked when the screen regains focus or the app returns. */
export function useCapturePermission(): CapturePermission {
  const available = Platform.OS === 'android' && isCaptureAvailable();
  const [granted, setGranted] = useState(() => available && isPermissionGranted());

  const refresh = useCallback(() => {
    setGranted(available && isPermissionGranted());
  }, [available]);

  useFocusEffect(refresh);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  return { available, granted, openSettings: openPermissionSettings };
}
