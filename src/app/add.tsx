/**
 * Deep link `finora://add?amount=500&note=petrol` (optionally `&kind=income`): opens the new-transaction
 * form with the amount, note and a suggested category filled in. Nothing is saved until the user taps Add, so
 * a voice routine ("Hey Google, open finora://add?amount=500&note=petrol") or any other app that opens the
 * link can only prefill a form, never write a transaction.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { parseAddLink } from '@/features/quick-add/add-link';

export default function AddLinkRoute() {
  const params = useLocalSearchParams<{ amount?: string; note?: string; kind?: string }>();
  useEffect(() => {
    const { kind, amount, note, categoryId } = parseAddLink(params);
    router.replace({
      pathname: '/transaction',
      params: { kind, ...(amount ? { amount } : {}), ...(note ? { note } : {}), ...(categoryId ? { categoryId } : {}) },
    });
    // The link is read once when the route opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <View />;
}
