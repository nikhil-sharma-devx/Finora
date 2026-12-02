export interface RaiseSplit {
  /** Percent of the raise that goes to investing. The three always add up to 100. */
  investPct: number;
  lifestylePct: number;
  goalPct: number;
}

export const DEFAULT_SPLIT: RaiseSplit = { investPct: 50, lifestylePct: 30, goalPct: 20 };

export function splitIsValid(split: RaiseSplit): boolean {
  const parts = [split.investPct, split.lifestylePct, split.goalPct];
  return parts.every((p) => Number.isFinite(p) && p >= 0) && Math.round(parts.reduce((s, p) => s + p, 0)) === 100;
}

export interface RaisePlan {
  /** Extra per month, before any tax change. */
  raiseMonthlyMinor: number;
  raiseYearlyMinor: number;
  newMonthlyMinor: number;
  investMonthlyMinor: number;
  lifestyleMonthlyMinor: number;
  /** The one-time goal share, counted per month and for a year. */
  goalMonthlyMinor: number;
  goalYearlyMinor: number;
}

/** From the current monthly pay and either a hike percentage or a new monthly pay. Null for unusable input. */
export function planRaise(
  currentMonthlyMinor: number,
  change: { hikePct: number } | { newMonthlyMinor: number },
  split: RaiseSplit,
): RaisePlan | null {
  if (!(currentMonthlyMinor > 0) || !splitIsValid(split)) return null;
  const newMonthly = 'hikePct' in change ? Math.round(currentMonthlyMinor * (1 + change.hikePct / 100)) : change.newMonthlyMinor;
  if (!Number.isFinite(newMonthly) || newMonthly <= currentMonthlyMinor) return null;
  const raise = newMonthly - currentMonthlyMinor;
  const invest = Math.round((raise * split.investPct) / 100);
  const lifestyle = Math.round((raise * split.lifestylePct) / 100);
  const goal = raise - invest - lifestyle;
  return {
    raiseMonthlyMinor: raise,
    raiseYearlyMinor: raise * 12,
    newMonthlyMinor: newMonthly,
    investMonthlyMinor: invest,
    lifestyleMonthlyMinor: lifestyle,
    goalMonthlyMinor: goal,
    goalYearlyMinor: goal * 12,
  };
}

export function parseSplit(raw: string | null): RaiseSplit {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<RaiseSplit>) : {};
    const candidate = { investPct: Number(v.investPct), lifestylePct: Number(v.lifestylePct), goalPct: Number(v.goalPct) };
    return splitIsValid(candidate) ? candidate : DEFAULT_SPLIT;
  } catch {
    return DEFAULT_SPLIT;
  }
}
