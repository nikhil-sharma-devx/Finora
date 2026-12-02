import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '@/lib/supabase';
import { withAppLockPaused } from '@/features/lock/lock-pause';

/** Reads key=value pairs from both the query string and the #fragment of a redirect URL. */
export function readRedirectParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  for (const part of [query, hash]) {
    for (const pair of part.split('&')) {
      if (!pair) continue;
      const [key, value = ''] = pair.split('=');
      params[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
    }
  }
  return params;
}

export class SignInCancelledError extends Error {
  constructor() {
    super('Sign-in was cancelled');
    this.name = 'SignInCancelledError';
  }
}

/**
 * Google sign-in through Supabase in the system browser (no native Google SDK needed).
 * The redirect URL is finora://auth-callback in builds, or an exp:// URL in Expo Go;
 * both must be allowed in Supabase → Authentication → URL Configuration.
 */
export async function signInWithGoogle(): Promise<void> {
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;

  const result = await withAppLockPaused(() => WebBrowser.openAuthSessionAsync(data.url, redirectTo));
  if (result.type !== 'success') throw new SignInCancelledError();

  const params = readRedirectParams(result.url);
  if (params.error) throw new Error(params.error_description || params.error);
  if (!params.access_token || !params.refresh_token) throw new Error('Google sign-in did not return a session.');

  const { error: sessionError } = await supabase.auth.setSession({
    access_token: params.access_token,
    refresh_token: params.refresh_token,
  });
  if (sessionError) throw sessionError;
}
