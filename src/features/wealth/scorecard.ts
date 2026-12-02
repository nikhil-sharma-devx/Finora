import { BUCKET_LABEL, BUCKET_TARGET, BUCKETS, type Bucket, type BucketSplit } from '@/domain/buckets';

export type RowStatus = 'ok' | 'high' | 'low';

export interface ScorecardRow {
  bucket: Bucket;
  label: string;
  /** Rounded whole percent of income. */
  pct: number;
  targetPct: number;
  /** Needs and wants should stay at or under their target, savings at or over it. */
  status: RowStatus;
}

export interface Scorecard {
  rows: ScorecardRow[];
  /** "61 / 32 / 7" style summary. */
  summary: string;
  verdict: string;
}

/** Null when there was no income to compare against. */
export function scorecard(split: BucketSplit): Scorecard | null {
  const shares = split.shares;
  if (!shares) return null;
  const rows = BUCKETS.map((bucket): ScorecardRow => {
    const pct = Math.round(shares[bucket] * 100);
    const targetPct = Math.round(BUCKET_TARGET[bucket] * 100);
    const status: RowStatus = bucket === 'savings' ? (pct >= targetPct ? 'ok' : 'low') : pct <= targetPct ? 'ok' : 'high';
    return { bucket, label: BUCKET_LABEL[bucket], pct, targetPct, status };
  });
  const by = Object.fromEntries(rows.map((r) => [r.bucket, r])) as Record<Bucket, ScorecardRow>;
  const summary = `${by.need.pct} / ${by.want.pct} / ${by.savings.pct}`;
  let verdict: string;
  if (by.savings.status === 'low') {
    verdict = `You are at ${summary}. Savings is low: aim for at least ${by.savings.targetPct}%.`;
  } else if (by.need.status === 'high' && by.want.status === 'high') {
    verdict = `You are at ${summary}. Saving well, but needs and wants are both above target.`;
  } else if (by.need.status === 'high') {
    verdict = `You are at ${summary}. Saving well; needs are above ${by.need.targetPct}%, so check fixed costs like rent.`;
  } else if (by.want.status === 'high') {
    verdict = `You are at ${summary}. Saving well; wants are above ${by.want.targetPct}%, a little trimming would help.`;
  } else {
    verdict = `You are at ${summary}. Right on the 50 / 30 / 20 track.`;
  }
  return { rows, summary, verdict };
}
