import { HeaderHeightContext } from 'expo-router/react-navigation';
import { use, type ReactNode } from 'react';
import { KeyboardAvoidingView, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Wraps a form screen so the focused field and the bottom action stay above
 * the keyboard. Android apps now run edge to edge, where the system no longer
 * resizes the window for the keyboard, so padding is applied on both
 * platforms, offset by the navigation header above the screen (if any).
 */
export function KeyboardView({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const headerHeight = use(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={headerHeight}>
      {children}
    </KeyboardAvoidingView>
  );
}
