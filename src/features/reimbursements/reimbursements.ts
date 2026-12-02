/** Pure helpers for the reimbursement tracker: totals and how long a claim has been waiting. */
import { daysBetween } from '@/domain/credit-card';
import type { IsoDate } from '@/domain/dates';

export type ReimbursementStatus = 'pending' | 'received';

export interface Reimbursement {
  id: string;
  title: string;
  amountMinor: number;
  claimedOn: IsoDate;
  status: ReimbursementStatus;
  receivedOn: IsoDate | null;
  txId: string | null;
  note: string;
}

/** A claim pending this many days or more is flagged: most offices pay within a month. */
export const STALE_AFTER_DAYS = 30;

export function claimAgeDays(claim: Pick<Reimbursement, 'claimedOn'>, today: IsoDate): number {
  return Math.max(daysBetween(claim.claimedOn, today), 0);
}

export function isStale(claim: Reimbursement, today: IsoDate): boolean {
  return claim.status === 'pending' && claimAgeDays(claim, today) >= STALE_AFTER_DAYS;
}

/** "Claimed today", "Waiting 12 days", "Waiting 45 days". */
export function ageLabel(claim: Reimbursement, today: IsoDate): string {
  const days = claimAgeDays(claim, today);
  if (claim.status === 'received') return claim.receivedOn ? `Received on ${claim.receivedOn}` : 'Received';
  if (days === 0) return 'Claimed today';
  return `Waiting ${days} day${days === 1 ? '' : 's'}`;
}

export interface ReimbursementSummary {
  pendingMinor: number;
  pendingCount: number;
  staleMinor: number;
  staleCount: number;
  receivedMinor: number;
}

export function summarise(claims: readonly Reimbursement[], today: IsoDate): ReimbursementSummary {
  const summary: ReimbursementSummary = { pendingMinor: 0, pendingCount: 0, staleMinor: 0, staleCount: 0, receivedMinor: 0 };
  for (const claim of claims) {
    if (claim.status === 'received') {
      summary.receivedMinor += claim.amountMinor;
      continue;
    }
    summary.pendingMinor += claim.amountMinor;
    summary.pendingCount += 1;
    if (isStale(claim, today)) {
      summary.staleMinor += claim.amountMinor;
      summary.staleCount += 1;
    }
  }
  return summary;
}
