import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

/**
 * Asks "Discard this entry?" when the user leaves a form (back button,
 * gesture, header arrow) while it holds unsaved input. Returns `allowLeave`,
 * which the form calls right before navigating away itself (after saving).
 */
export function useDiscardGuard(hasUnsavedInput: boolean): () => void {
  const [leaving, setLeaving] = useState(false);
  const disablePrevention = usePreventRemove(hasUnsavedInput && !leaving, ({ repeat }) => {
    Alert.alert('Discard this entry?', 'What you have entered will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          repeat();
        },
      },
    ]);
  });
  return () => {
    setLeaving(true);
    disablePrevention();
  };
}
