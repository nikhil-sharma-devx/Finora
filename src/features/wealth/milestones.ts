const RUPEES = 100;

/** Savings milestones in minor units (paise): ₹1 lakh, 5 lakh, 10 lakh, 25 lakh, 50 lakh, 1 crore. */
export const MILESTONES_MINOR: readonly number[] = [1_00_000, 5_00_000, 10_00_000, 25_00_000, 50_00_000, 1_00_00_000].map((r) => r * RUPEES);

export interface MilestoneStatus {
  /** The milestone being worked towards, or null once every milestone is reached. */
  nextMinor: number | null;
  /** The last milestone reached, or null before the first. */
  lastReachedMinor: number | null;
  reachedCount: number;
  /** Progress from the last milestone (or zero) to the next one, 0 to 1. 1 when all are reached. */
  progress: number;
  remainingMinor: number;
}

export function milestoneStatus(savedMinor: number): MilestoneStatus {
  const saved = Math.max(savedMinor, 0);
  const reached = MILESTONES_MINOR.filter((m) => saved >= m);
  const lastReached = reached.length > 0 ? reached[reached.length - 1] : null;
  const next = MILESTONES_MINOR.find((m) => saved < m) ?? null;
  if (next === null) return { nextMinor: null, lastReachedMinor: lastReached, reachedCount: reached.length, progress: 1, remainingMinor: 0 };
  const from = lastReached ?? 0;
  return {
    nextMinor: next,
    lastReachedMinor: lastReached,
    reachedCount: reached.length,
    progress: (saved - from) / (next - from),
    remainingMinor: next - saved,
  };
}
