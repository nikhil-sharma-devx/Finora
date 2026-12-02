/**
 * Deep-link landing route for the "Repeat" widget tile. Hands control to the
 * home screen with a flag, which runs the repeat-last action and shows a
 * toast with Undo. Kept as a passthrough so the toast lives on a real screen
 * — toasts rendered on an intermediate route disappear with the route.
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

export default function QuickRepeatRoute() {
  useEffect(() => {
    router.replace({ pathname: '/(tabs)', params: { quickRepeat: '1' } });
  }, []);
  return <View />;
}
