import { formatMinor, type CurrencyCode } from '@/domain/money';

export const MY_UPI_ID_KEY = 'my_upi_id';
const UPI_ID = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i;

export const isUpiId = (s: string) => UPI_ID.test(s.trim());

/** A UPI "pay" link: opens GPay, PhonePe or Paytm with the amount filled in. */
export function upiPayLink(upiId: string, payeeName: string, amountMinor: number, note: string): string {
  const params = new URLSearchParams({ pa: upiId.trim(), pn: payeeName, am: (amountMinor / 100).toFixed(2), cu: 'INR', tn: note.slice(0, 50) });
  return `upi://pay?${params.toString()}`;
}

export function reminderMessage(input: { personName: string; amountMinor: number; currency: CurrencyCode; upiId: string | null }): string {
  const amount = formatMinor(input.amountMinor, input.currency);
  const lines = [`Hi ${input.personName}, a gentle reminder about the ${amount} from our shared expenses.`];
  if (input.upiId && input.currency === 'INR') {
    lines.push(`You can pay by UPI to ${input.upiId.trim()}, or tap: ${upiPayLink(input.upiId, input.upiId.trim().split('@')[0], input.amountMinor, 'Shared expenses')}`);
  }
  lines.push('Thanks!');
  return lines.join('\n');
}
