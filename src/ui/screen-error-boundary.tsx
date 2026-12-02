import { Component, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/ui/icon';
import { Button, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** The "something went wrong" screen, shared by the route and in-app error boundaries. */
export function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.error, { backgroundColor: t.background }]}>
      <Icon name="circle-alert" size={40} color={t.expense} />
      <Text variant="title" center>
        Something went wrong
      </Text>
      <Text tone="muted" center>
        Your data is safe. Try again, and if this keeps happening, restart the app.
      </Text>
      <Button title="Try again" onPress={onRetry} style={styles.retry} />
    </View>
  );
}

interface State {
  error: Error | null;
  attempt: number;
}

/**
 * Catches errors thrown by screens *inside* the app's providers. Expo Router's
 * route-level ErrorBoundary sits above the root layout, so falling back to it
 * unmounts the providers, which closes the database under everything still
 * running ("Access to closed resource"). Retrying remounts only the screens.
 */
export class ScreenErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled screen error', error);
  }

  private retry = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));

  render() {
    if (this.state.error) return <ErrorFallback onRetry={this.retry} />;
    return <View key={this.state.attempt} style={styles.flex}>{this.props.children}</View>;
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  error: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  retry: { alignSelf: 'stretch', marginTop: space.md },
});
