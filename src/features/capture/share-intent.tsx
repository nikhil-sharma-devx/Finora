/**
 * "Share to Finora": a bank SMS (text) or a payment-success screenshot
 * (image) shared from another app opens the transaction form filled in.
 * Nothing is saved until the user taps Save. Screenshots are read with
 * on-device OCR; the image never leaves the phone.
 */
import { router, useRootNavigationState } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useShareIntent, type ShareIntent } from 'expo-share-intent';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { listAccounts } from '@/db/accounts-repository';
import { loadCategoryRules } from '@/db/planning-repository';
import { todayIso } from '@/domain/dates';
import { encodeDrafts } from '@/features/voice/drafts';
import { useToast } from '@/ui/toast';

import { paymentDraft } from './capture-draft';
import { parseNotification, type ParsedPayment } from './parse-notification';

/** Text recognised in an image, or null when OCR is not in this build or fails. */
async function recognizeImageText(path: string): Promise<string | null> {
  try {
    // Loaded lazily: the native OCR module is only in Android development and release builds.
    const { recognizeText } = await import('@infinitered/react-native-mlkit-text-recognition');
    const result = await recognizeText(path);
    return result.text || null;
  } catch (e) {
    console.warn('Could not read the shared image', e);
    return null;
  }
}

/** The payment in a share: the text itself, else the text read from the first shared image. */
export async function readSharedPayment(intent: Pick<ShareIntent, 'text' | 'files'>): Promise<ParsedPayment | null> {
  if (intent.text) {
    const parsed = parseNotification(intent.text);
    if (parsed) return parsed;
  }
  const image = intent.files?.find((f) => f.mimeType?.startsWith('image/'));
  if (!image) return null;
  const text = await recognizeImageText(image.path);
  return text ? parseNotification(text, { screenshot: true }) : null;
}

/**
 * Listens for shares and opens the filled-in form. Mount once inside the SQLite and toast providers and
 * inside the router (e.g. in the root layout's provider tree). Renders nothing. Android only.
 */
export function ShareIntentHandler() {
  const db = useSQLiteContext();
  const toast = useToast();
  const navigationState = useRootNavigationState();
  const navigationReady = Boolean(navigationState?.key);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    resetOnBackground: true,
    disabled: Platform.OS !== 'android',
  });
  const busy = useRef(false);

  useEffect(() => {
    if (!hasShareIntent || !navigationReady || busy.current) return;
    busy.current = true;
    const intent = shareIntent;
    resetShareIntent();
    (async () => {
      const payment = await readSharedPayment(intent);
      if (!payment) {
        toast({ message: 'No completed payment found in what you shared.', tone: 'error' });
        return;
      }
      const [rules, accounts] = await Promise.all([loadCategoryRules(db), listAccounts(db, todayIso())]);
      const draft = paymentDraft(payment, { rules, accounts, occurredOn: todayIso() });
      router.push({ pathname: '/transaction', params: { drafts: encodeDrafts([draft]) } });
      toast({ message: 'Filled in from what you shared. Check it, then save.', tone: 'info' });
    })()
      .catch((e: unknown) => {
        console.warn('Could not open the shared payment', e);
        toast({ message: 'Could not read what you shared.', tone: 'error' });
      })
      .finally(() => {
        busy.current = false;
      });
  }, [db, hasShareIntent, navigationReady, resetShareIntent, shareIntent, toast]);

  return null;
}
