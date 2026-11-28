import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error(
    'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Add them to .env and restart Expo.',
  );
}

/** False while Expo pre-renders or bundles in Node (no window); sessions are only stored on a real device or browser. */
const canPersistSession = Platform.OS !== 'web' || typeof window !== 'undefined';

export const supabase = createClient(url, publishableKey, {
  auth: {
    storage: canPersistSession ? AsyncStorage : undefined,
    persistSession: canPersistSession,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

/** A client that stores nothing and never touches the app's own session (used to finish an offline sign-out). */
export function createIsolatedClient() {
  return createClient(url!, publishableKey!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'finora-isolated' },
  });
}

// Only refresh the session while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
