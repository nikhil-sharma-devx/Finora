import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from './icon';
import { Text } from './primitives';
import { elevation, radius, space, TAB_BAR_INSET } from './theme';

interface ToastOptions {
  message: string;
  tone?: 'success' | 'error' | 'info';
  /** Where it appears: above the tab bar (default) or at the top of the screen, as for "Refreshed". */
  position?: 'bottom' | 'top';
  /** e.g. "Undo" */
  action?: { label: string; onPress: () => void };
}

const ToastContext = createContext<((toast: ToastOptions) => void) | null>(null);

const DURATION_MS = 3500;
/** Toasts with an action (Undo) stay longer, so there is time to reach the button. */
const ACTION_DURATION_MS = 8000;

/** Brief confirmation messages ("Saved", "Deleted · Undo") shown above the tab bar. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastOptions & { id: number }) | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const hide = useCallback(() => {
    Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setToast(null));
  }, [opacity]);

  const show = useCallback(
    (next: ToastOptions) => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ ...next, id: Date.now() });
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      timer.current = setTimeout(hide, next.action ? ACTION_DURATION_MS : DURATION_MS);
    },
    [hide, opacity],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const icon = toast?.tone === 'error' ? 'circle-alert' : toast?.tone === 'info' ? 'info' : 'circle-check';
  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.wrap, toast.position === 'top' ? { top: insets.top + space.md } : { bottom: TAB_BAR_INSET + insets.bottom + space.lg + 64 }, { opacity }]}>
          <View style={[styles.toast, elevation.raised]} accessibilityLiveRegion="polite" accessibilityRole="alert">
            <Icon name={icon} size={18} color={toast.tone === 'error' ? '#FF8A8C' : '#7EE2C9'} />
            <Text variant="label" color="#FFFFFF" style={styles.message} numberOfLines={2}>
              {toast.message}
            </Text>
            {toast.action && (
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => {
                  toast.action?.onPress();
                  hide();
                }}>
                <Text variant="bodyStrong" color="#7EE2C9">
                  {toast.action.label}
                </Text>
              </Pressable>
            )}
          </View>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside ToastProvider');
  return show;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: '#14201E',
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    maxWidth: 520,
    width: '100%',
  },
  message: { flex: 1 },
});
