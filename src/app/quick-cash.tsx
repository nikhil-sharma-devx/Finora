/**
 * Deep-link landing route for the "Cash" widget tile. It never renders UI —
 * it's a passthrough that hands control to the home screen with a flag,
 * which opens the quick-cash sheet there. Keeping the state on home means
 * the sheet dismisses onto the normal home view (not an empty intermediate).
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

export default function QuickCashRoute() {
  useEffect(() => {
    router.replace({ pathname: '/(tabs)', params: { quickCash: '1' } });
  }, []);
  return <View />;
}
