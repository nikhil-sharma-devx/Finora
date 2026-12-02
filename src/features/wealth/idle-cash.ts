import { addDays, type IsoDate } from '@/domain/dates';

/** Savings sitting in a bank account above this, for this long, are probably earning less than they could. */
export const IDLE_THRESHOLD_MINOR = 50_000_00;
export const IDLE_DAYS = 60;

export interface TxEffectRow {
  day: IsoDate;
  kind: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  accountId: string | null;
  toAccountId: string | null;
}

/** Net change per day to the balance of the given accounts together (transfers between them cancel out). */
export function dailyEffects(rows: readonly TxEffectRow[], accountIds: ReadonlySet<string>): Map<IsoDate, number> {
  const byDay = new Map<IsoDate, number>();
  const add = (day: IsoDate, delta: number) => byDay.set(day, (byDay.get(day) ?? 0) + delta);
  for (const r of rows) {
    const from = r.accountId !== null && accountIds.has(r.accountId);
    const to = r.toAccountId !== null && accountIds.has(r.toAccountId);
    if (r.kind === 'expense' && from) add(r.day, -r.amountMinor);
    else if (r.kind === 'income' && from) add(r.day, r.amountMinor);
    else if (r.kind === 'transfer') {
      if (from) add(r.day, -r.amountMinor);
      if (to) add(r.day, r.amountMinor);
    }
  }
  return byDay;
}

export interface IdleCashStatus {
  currentMinor: number;
  /** False when the balance history could not be rebuilt honestly (a balance was entered inside the window). */
  derivable: boolean;
  /** Days in a row, ending today, that the balance stayed above the threshold. Only meaningful when derivable. */
  daysAbove: number;
  /** The lowest balance in the window. Only meaningful when derivable. */
  lowestMinor: number;
  /** True when the money has sat above the threshold for the whole window. */
  idle: boolean;
  /** Above the threshold right now (the only thing known when the history cannot be rebuilt). */
  highNow: boolean;
}

/**
 * Walks the balance backwards from today using each day's net effect. `derivable` must be false when the history
 * before an entered balance is unknown (the balance was set inside the window).
 */
export function idleCashStatus(input: {
  currentMinor: number;
  effects: ReadonlyMap<IsoDate, number>;
  today: IsoDate;
  derivable: boolean;
  thresholdMinor?: number;
  windowDays?: number;
}): IdleCashStatus {
  const threshold = input.thresholdMinor ?? IDLE_THRESHOLD_MINOR;
  const window = input.windowDays ?? IDLE_DAYS;
  const highNow = input.currentMinor > threshold;
  if (!input.derivable) {
    return { currentMinor: input.currentMinor, derivable: false, daysAbove: 0, lowestMinor: input.currentMinor, idle: false, highNow };
  }
  let balance = input.currentMinor;
  let day = input.today;
  let lowest = balance;
  let daysAbove = 0;
  let stillAbove = true;
  for (let i = 0; i < window; i++) {
    // `balance` is the balance at the end of `day`.
    lowest = Math.min(lowest, balance);
    if (stillAbove && balance > threshold) daysAbove += 1;
    else stillAbove = false;
    balance -= input.effects.get(day) ?? 0;
    day = addDays(day, -1);
  }
  return { currentMinor: input.currentMinor, derivable: true, daysAbove, lowestMinor: lowest, idle: daysAbove >= window, highNow };
}
