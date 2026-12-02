/**
 * Turns a captured or shared payment into a transaction draft for the form.
 * The draft is only a suggestion: the user checks it and taps Save.
 */
import { suggestCategoryId } from '@/domain/categories';
import { toIsoDate, type IsoDate } from '@/domain/dates';
import { learnedCategory, payeeLabel } from '@/domain/merchant';
import type { Account } from '@/domain/types';
import type { TxDraft } from '@/features/voice/drafts';

import { captureMerchantText } from './captures-repository';
import type { ParsedPayment } from './parse-notification';

/**
 * The Finora account a capture's last digits point to: the single open account whose last 4 digits end with
 * them (ICICI SMS give only 3). Null when none or several match, so the form falls back to the usual account.
 */
export function matchAccount(accounts: readonly Pick<Account, 'id' | 'last4' | 'archivedAt'>[], hint: string | null): string | null {
  if (!hint) return null;
  const matches = accounts.filter((a) => !a.archivedAt && a.last4 && a.last4.endsWith(hint));
  return matches.length === 1 ? matches[0].id : null;
}

type PaymentLike = Pick<ParsedPayment, 'kind' | 'amountMinor' | 'payee' | 'upiId' | 'accountHint'>;

/** The category to suggest: the one the user taught for this payee, else a known-merchant guess. */
export function suggestedCategory(rules: ReadonlyMap<string, string>, payment: Pick<PaymentLike, 'kind' | 'payee' | 'upiId'>): string {
  const text = captureMerchantText({ ...payment, text: '' });
  return learnedCategory(rules, text, payment.kind) ?? suggestCategoryId(text, payment.kind);
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** "RAMESH KUMAR" -> "Ramesh Kumar"; a UPI ID stays as it is; otherwise the best name in the text. */
export function captureTitle(c: Pick<PaymentLike, 'payee' | 'upiId'> & { text?: string }): string {
  if (c.payee) return c.payee === c.payee.toUpperCase() && c.payee.length > 3 ? titleCase(c.payee) : c.payee;
  if (c.upiId) return payeeLabel(c.upiId);
  return c.text ? payeeLabel(c.text) : 'Unknown payee';
}

export function paymentDraft(
  payment: PaymentLike,
  ctx: { rules: ReadonlyMap<string, string>; accounts: readonly Pick<Account, 'id' | 'last4' | 'archivedAt'>[]; occurredOn: IsoDate },
): TxDraft {
  return {
    kind: payment.kind,
    amountMinor: payment.amountMinor,
    categoryId: suggestedCategory(ctx.rules, payment),
    accountId: matchAccount(ctx.accounts, payment.accountHint),
    toAccountId: null,
    // The UPI ID in the note is what the form learns the category by, so people and small shops stay apart.
    note: captureMerchantText({ ...payment, text: '' }).slice(0, 100),
    occurredOn: ctx.occurredOn,
  };
}

/** Local calendar date of a capture's ISO timestamp. */
export function captureDate(postedAt: string): IsoDate {
  return toIsoDate(new Date(postedAt));
}

const SOURCES: Record<string, string> = {
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'com.phonepe.app': 'PhonePe',
  'net.one97.paytm': 'Paytm',
  'in.org.npci.upiapp': 'BHIM',
  'com.dreamplug.androidapp': 'CRED',
  'in.amazon.mShop.android.shopping': 'Amazon Pay',
  'com.mobikwik_new': 'MobiKwik',
  'com.freecharge.android': 'Freecharge',
  'money.jupiter': 'Jupiter',
  'com.epifi.paisa': 'Fi',
  'indwin.c3.shareapp': 'slice',
  'com.sbi.lotusintouch': 'SBI YONO',
  'com.snapwork.hdfc': 'HDFC Bank',
  'com.csam.icici.bank.imobile': 'ICICI iMobile',
  'com.axis.mobile': 'Axis Mobile',
  'com.msf.kbank.mobile': 'Kotak',
  'com.bankofbaroda.mconnect': 'Bank of Baroda',
  'com.idfcfirstbank.optimus': 'IDFC FIRST',
  'com.google.android.apps.messaging': 'SMS',
  'com.samsung.android.messaging': 'SMS',
  'com.android.mms': 'SMS',
  'com.truecaller': 'SMS',
  share: 'Shared',
};

/** A readable name for the app a capture came from. */
export function sourceLabel(source: string): string {
  return SOURCES[source] ?? source.split('.').pop() ?? source;
}
