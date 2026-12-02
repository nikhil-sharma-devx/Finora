import { cycleEndingOn, cyclesDueBetween, daysBetween, lastStatementDate, nextStatementDate, previousStatementDate } from './credit-card';
import { addDays, monthRange, type IsoDate, type MonthKey } from './dates';
import { occurrencesBetween, type Frequency } from './recurrence';
import type { TxKind } from './types';

/**
 * Cash flow: money arriving in and leaving your bank, cash and wallet
 * accounts ("liquid" accounts). Card purchases are not cash flow until the
 * card bill is paid, so they show up as the bill instead.
 */

export type CashEventKind = 'income' | 'expense' | 'emi' | 'card_due' | 'transfer';

export interface CashEvent {
  id: string;
  date: IsoDate;
  direction: 'in' | 'out';
  amountMinor: number;
  kind: CashEventKind;
  label: string;
  categoryId: string | null;
  /** True for expected items (recurring rules, EMIs, card dues), false for recorded transactions. */
  projected: boolean;
  /** A reminder that was due before today and not yet paid; shown on today. */
  overdue?: boolean;
  /** Estimated amounts (e.g. a card bill that has not been generated yet). */
  estimate?: boolean;
  /** What a projected amount is made of (projected card bills). */
  breakdown?: CashEventPart[];
  /** How an estimated amount was worked out, in words. */
  basis?: string;
}

export interface CashEventPart {
  label: string;
  /** Negative for credits (e.g. an expected refund). */
  amountMinor: number;
  /** True for a guess from past spending; false for known items such as recurring charges. */
  estimate: boolean;
}

/** The parts of a recurring rule the projection needs (structurally matches RecurringRule). */
export interface ProjectableRule {
  id: string;
  name: string;
  kind: TxKind;
  amountMinor: number;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  frequency: Frequency;
  anchorDate: IsoDate;
  endDate: IsoDate | null;
  nextDue: IsoDate | null;
  mode: 'auto' | 'remind';
}

/** Whether an account holds spendable money. `null` means the account is not tracked. */
export type LiquidTest = (accountId: string | null) => boolean;

/** Which way a transaction moves liquid money, or null when it doesn't (card purchases, moves between your own bank accounts). */
export function liquidDirection(
  tx: { kind: TxKind; accountId: string | null; toAccountId: string | null },
  isLiquid: LiquidTest,
): 'in' | 'out' | null {
  if (tx.kind === 'income') return isLiquid(tx.accountId) ? 'in' : null;
  if (tx.kind === 'expense') return isLiquid(tx.accountId) ? 'out' : null;
  const from = tx.accountId !== null && isLiquid(tx.accountId);
  const to = tx.toAccountId !== null && isLiquid(tx.toAccountId);
  if (from && !to) return 'out';
  if (!from && to) return 'in';
  return null;
}

/**
 * Expected occurrences of recurring rules from `from` to `to`. Only dates after
 * `today` are projected (earlier ones are already recorded transactions),
 * except reminders still waiting to be confirmed, which land on today.
 */
export function projectRules(
  rules: readonly ProjectableRule[],
  range: { from: IsoDate; to: IsoDate; today: IsoDate },
  options: {
    isLiquid: LiquidTest;
    isEmi?: (rule: ProjectableRule) => boolean;
    isCard?: (accountId: string | null) => boolean;
    /** The amount of one occurrence, when it differs from the rule's (e.g. a loan instalment the user changed). */
    amountFor?: (rule: ProjectableRule, date: IsoDate) => number;
  },
): CashEvent[] {
  const events: CashEvent[] = [];
  const tomorrow = addDays(range.today, 1);
  for (const rule of rules) {
    if (!rule.nextDue) continue;
    // A transfer into a card is a bill payment; card dues already cover it.
    if (rule.kind === 'transfer' && options.isCard?.(rule.toAccountId)) continue;
    // Untracked accounts on a rule are assumed to be your main account.
    const direction = liquidDirection(rule, (id) => id === null || options.isLiquid(id));
    if (!direction) continue;

    const pendingReminder = rule.mode === 'remind' && rule.nextDue <= range.today;
    const start = pendingReminder ? rule.nextDue : rule.nextDue > range.today ? rule.nextDue : tomorrow;
    const kind: CashEventKind = options.isEmi?.(rule) ? 'emi' : rule.kind;
    for (const date of occurrencesBetween(rule.anchorDate, rule.frequency, start, range.to, rule.endDate, 400)) {
      const shown = date < range.today ? range.today : date;
      if (shown < range.from) continue;
      events.push({
        id: `rule:${rule.id}:${date}`,
        date: shown,
        direction,
        amountMinor: options.amountFor ? options.amountFor(rule, date) : rule.amountMinor,
        kind,
        label: rule.name,
        categoryId: rule.categoryId,
        projected: true,
        overdue: date < range.today || undefined,
      });
    }
  }
  return events;
}

export interface CardDue {
  cardId: string;
  label: string;
  dueDate: IsoDate;
  remainingMinor: number;
  estimate?: boolean;
  /** Tells apart several dues of one card on the same date (e.g. "so far" and "rest of cycle"). */
  key?: string;
  breakdown?: CashEventPart[];
  basis?: string;
}

/** Card bills still to pay as cash going out on their due date (overdue ones land on today). */
export function cardDueEvents(dues: readonly CardDue[], today: IsoDate): CashEvent[] {
  return dues
    .filter((d) => d.remainingMinor > 0)
    .map((d) => ({
      id: `card:${d.cardId}:${d.dueDate}${d.key ? `:${d.key}` : ''}`,
      date: d.dueDate < today ? today : d.dueDate,
      direction: 'out' as const,
      amountMinor: d.remainingMinor,
      kind: 'card_due' as const,
      label: d.label,
      categoryId: null,
      projected: true,
      overdue: d.dueDate < today || undefined,
      estimate: d.estimate || undefined,
      breakdown: d.breakdown,
      basis: d.basis,
    }));
}

// ---------------------------------------------------------------- projected card bills

/** A recorded transaction as the card-spend estimate needs it (structurally matches Transaction). */
export interface CardHistoryTx {
  id: string;
  kind: TxKind;
  amountMinor: number;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  note: string;
  occurredOn: IsoDate;
  dedupeKey: string | null;
}

export interface CardForProjection {
  id: string;
  name: string;
  statementDay: number;
  dueDay: number;
}

/** How many complete cycles the everyday-spend estimate looks back over. */
export const ESTIMATE_CYCLES = 3;
/** Single charges or refunds above Q3 + k·IQR of the history count as one-offs. */
const OUTLIER_IQR_FACTOR = 3;
/** Below this many charges there is too little to call anything an outlier. */
const OUTLIER_MIN_SAMPLES = 8;
/** An outlier is also at least this many times the upper-quartile charge. */
const OUTLIER_MIN_MULTIPLE = 4;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Recurring rules that charge (or credit) this card, by the card's account id. */
function cardRules(rules: readonly ProjectableRule[], cardId: string, isCard: (id: string | null) => boolean): ProjectableRule[] {
  return rules.filter(
    (r) =>
      r.accountId === cardId &&
      (r.kind === 'expense' || r.kind === 'income' || (r.kind === 'transfer' && r.toAccountId !== null && !isCard(r.toAccountId))),
  );
}

/**
 * Whether a card transaction was (very likely) made by a recurring rule, so
 * the everyday-spend estimate leaves it out and recurring items are not
 * counted twice. Rule-made transactions carry a `rec:` dedupe key; manual
 * entries of a recurring item are matched on amount plus category or name.
 */
export function isRecurringCardTx(tx: CardHistoryTx, rules: readonly ProjectableRule[]): boolean {
  if (tx.dedupeKey?.startsWith('rec:')) return true;
  const note = tx.note.trim().toLowerCase();
  return rules.some(
    (r) =>
      r.accountId === tx.accountId &&
      r.kind === tx.kind &&
      r.amountMinor === tx.amountMinor &&
      ((r.categoryId !== null && r.categoryId === tx.categoryId) || (note !== '' && note === r.name.trim().toLowerCase())),
  );
}

export interface CycleSpend {
  start: IsoDate;
  end: IsoDate;
  /** Everyday (non-recurring) charges less refunds, never below zero. */
  spentMinor: number;
}

export interface CardSpendEstimate {
  /** Median everyday spend per cycle; null without any complete tracked cycle. */
  perCycleMinor: number | null;
  /** The complete cycles used, most recent first. */
  cycles: CycleSpend[];
  /** One-off charges and refunds left out as outliers. */
  outliersExcluded: number;
}

/**
 * Typical everyday spending on a card per billing cycle: the median of the
 * last `ESTIMATE_CYCLES` complete cycles' charges, without
 * - recurring items (projected separately, by rule),
 * - bill payments and moves between cards (transfers into the card or to
 *   another card are not spending),
 * - one-off outliers (unusually large single charges or refunds),
 * and with refunds netted off the cycle they arrived in.
 *
 * @param trackedFrom first day the card's history is complete; cycles that
 *   start earlier are partial and are skipped. Null means no history.
 */
export function estimateCardSpend(input: {
  card: Pick<CardForProjection, 'id' | 'statementDay'>;
  transactions: readonly CardHistoryTx[];
  rules: readonly ProjectableRule[];
  isCard: (accountId: string | null) => boolean;
  today: IsoDate;
  trackedFrom: IsoDate | null;
  cycleCount?: number;
}): CardSpendEstimate {
  const { card, today, trackedFrom } = input;
  const count = input.cycleCount ?? ESTIMATE_CYCLES;
  const cycles: { start: IsoDate; end: IsoDate }[] = [];
  let end = lastStatementDate(today, card.statementDay);
  for (let i = 0; i < count && trackedFrom !== null; i++) {
    const cycle = cycleEndingOn(end, card.statementDay);
    if (cycle.start < trackedFrom) break;
    cycles.push(cycle);
    end = previousStatementDate(end, card.statementDay);
  }
  if (cycles.length === 0) return { perCycleMinor: null, cycles: [], outliersExcluded: 0 };

  const oldest = cycles[cycles.length - 1].start;
  const newest = cycles[0].end;
  const rules = cardRules(input.rules, card.id, input.isCard);
  const items: { tx: CardHistoryTx; sign: 1 | -1 }[] = [];
  for (const tx of input.transactions) {
    if (tx.accountId !== card.id || tx.occurredOn < oldest || tx.occurredOn > newest) continue;
    if (isRecurringCardTx(tx, rules)) continue;
    if (tx.kind === 'expense') items.push({ tx, sign: 1 });
    else if (tx.kind === 'income') items.push({ tx, sign: -1 }); // a refund or cashback
    // Cash taken out of the card into one of your accounts is a charge; card-to-card moves and untracked targets are not counted.
    else if (tx.toAccountId !== null && !input.isCard(tx.toAccountId)) items.push({ tx, sign: 1 });
  }

  const charges = items.filter((i) => i.sign === 1).map((i) => i.tx.amountMinor).sort((a, b) => a - b);
  let fence = Infinity;
  if (charges.length >= OUTLIER_MIN_SAMPLES) {
    const q1 = quantile(charges, 0.25);
    const q3 = quantile(charges, 0.75);
    // The floor keeps very uniform spending (IQR near zero) from turning ordinary amounts into outliers.
    fence = Math.max(q3 + OUTLIER_IQR_FACTOR * (q3 - q1), q3 * OUTLIER_MIN_MULTIPLE);
  }
  let outliersExcluded = 0;
  const totals = cycles.map((c) => ({ ...c, spentMinor: 0 }));
  for (const { tx, sign } of items) {
    if (tx.amountMinor > fence) {
      outliersExcluded++;
      continue;
    }
    const cycle = totals.find((c) => tx.occurredOn >= c.start && tx.occurredOn <= c.end);
    if (cycle) cycle.spentMinor += sign * tx.amountMinor;
  }
  for (const c of totals) c.spentMinor = Math.max(c.spentMinor, 0);
  return { perCycleMinor: Math.round(median(totals.map((c) => c.spentMinor))), cycles: totals, outliersExcluded };
}

/** Rule charges on the card between `from` and `to`, grouped per rule. */
function ruleParts(rules: readonly ProjectableRule[], from: IsoDate, to: IsoDate): CashEventPart[] {
  const parts: CashEventPart[] = [];
  for (const rule of rules) {
    if (!rule.nextDue) continue;
    const start = rule.nextDue > from ? rule.nextDue : from;
    const n = occurrencesBetween(rule.anchorDate, rule.frequency, start, to, rule.endDate, 400).length;
    if (n === 0) continue;
    const sign = rule.kind === 'income' ? -1 : 1;
    parts.push({ label: n > 1 ? `${rule.name} ×${n}` : rule.name, amountMinor: sign * rule.amountMinor * n, estimate: false });
  }
  return parts;
}

function basisText(estimate: CardSpendEstimate): string | undefined {
  if (estimate.perCycleMinor === null) return 'No full billing cycle recorded yet, so only recurring charges are included.';
  const n = estimate.cycles.length;
  const outliers = estimate.outliersExcluded ? `, leaving out ${estimate.outliersExcluded} unusually large item${estimate.outliersExcluded === 1 ? '' : 's'}` : '';
  return `Everyday spending is the median of your last ${n === 1 ? 'billing cycle' : `${n} billing cycles`} on this card, without recurring items, bill payments or refunds counted twice${outliers}.`;
}

/**
 * Expected card bills that have not been generated yet, due between `from`
 * and `to`. Each is the card's recurring charges in that cycle plus the
 * estimated everyday spending:
 * - the open cycle (closing on the next statement) gets a "rest of cycle"
 *   bill for what is still to come; what has already been spent is the
 *   separate "so far" bill;
 * - every later cycle gets a full estimated bill.
 * The latest generated bill is not projected here (it is known).
 */
export function projectCardBills(input: {
  card: CardForProjection;
  rules: readonly ProjectableRule[];
  isCard: (accountId: string | null) => boolean;
  estimate: CardSpendEstimate;
  today: IsoDate;
  from: IsoDate;
  to: IsoDate;
}): CardDue[] {
  const { card, today, estimate } = input;
  const rules = cardRules(input.rules, card.id, input.isCard);
  const openStatement = nextStatementDate(today, card.statementDay);
  const basis = basisText(estimate);
  const dues: CardDue[] = [];

  for (const cycle of cyclesDueBetween(input.from, input.to, card.statementDay, card.dueDay)) {
    if (cycle.end < openStatement) continue; // already generated: a known bill
    const open = cycle.end === openStatement;
    // Rule charges start at each rule's next due date, so ones already recorded are not counted again;
    // a reminder still waiting to be confirmed is not recorded yet and does count.
    const parts = ruleParts(rules, cycle.start, cycle.end);
    if (estimate.perCycleMinor !== null && estimate.perCycleMinor > 0) {
      let amount = estimate.perCycleMinor;
      if (open) {
        // Only the days still to come: tomorrow up to the statement date.
        const cycleDays = daysBetween(addDays(cycle.start, -1), cycle.end);
        const remaining = daysBetween(today, cycle.end);
        amount = Math.round((estimate.perCycleMinor * remaining) / cycleDays);
      }
      if (amount > 0) parts.push({ label: open ? 'Everyday spending, rest of cycle' : 'Everyday spending', amountMinor: amount, estimate: true });
    }
    const total = parts.reduce((s, p) => s + p.amountMinor, 0);
    if (total <= 0) continue;
    dues.push({
      cardId: card.id,
      key: open ? 'rest' : 'projected',
      label: open ? `${card.name} bill, rest of cycle (estimated)` : `${card.name} bill (estimated)`,
      dueDate: cycle.dueDate,
      remainingMinor: total,
      estimate: true,
      breakdown: parts,
      basis: parts.some((p) => p.estimate) || estimate.perCycleMinor === null ? basis : undefined,
    });
  }
  return dues;
}

/** Recorded transactions as cash events; ones that don't move liquid money are left out. */
export function transactionEvents(
  transactions: readonly { id: string; kind: TxKind; amountMinor: number; categoryId: string | null; accountId: string | null; toAccountId: string | null; note: string; occurredOn: IsoDate }[],
  isLiquid: LiquidTest,
  labelFor: (tx: { kind: TxKind; categoryId: string | null; note: string }) => string,
): CashEvent[] {
  const events: CashEvent[] = [];
  for (const tx of transactions) {
    const direction = liquidDirection(tx, isLiquid);
    if (!direction) continue;
    events.push({
      id: `tx:${tx.id}`,
      date: tx.occurredOn,
      direction,
      amountMinor: tx.amountMinor,
      kind: tx.kind,
      label: labelFor(tx),
      categoryId: tx.categoryId,
      projected: false,
    });
  }
  return events;
}

export interface CashFlowDay {
  date: IsoDate;
  inflowMinor: number;
  outflowMinor: number;
  events: CashEvent[];
  /** Liquid money at the end of the day: actual up to today, projected after. */
  balanceMinor: number;
  isPast: boolean;
  isToday: boolean;
}

export interface CashFlowMonth {
  month: MonthKey;
  days: CashFlowDay[];
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  inflowMinor: number;
  outflowMinor: number;
  /** Lowest end-of-day balance from today on (or over the whole month for a past month). */
  lowest: { date: IsoDate; balanceMinor: number } | null;
  /** First future day the balance is expected to go below zero. */
  firstNegative: IsoDate | null;
}

/**
 * Lays the events out on the month's days with a running balance.
 *
 * @param openingBalanceMinor liquid money at the end of the day before the month starts.
 * Past days should carry recorded transactions; days after today, projected items.
 */
export function buildCashFlowMonth(input: {
  month: MonthKey;
  today: IsoDate;
  openingBalanceMinor: number;
  events: readonly CashEvent[];
}): CashFlowMonth {
  const { start, end } = monthRange(input.month);
  const byDate = new Map<IsoDate, CashEvent[]>();
  for (const e of input.events) {
    if (e.date < start || e.date > end) continue;
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }

  const days: CashFlowDay[] = [];
  let balance = input.openingBalanceMinor;
  let inflow = 0;
  let outflow = 0;
  let lowest: CashFlowMonth['lowest'] = null;
  let firstNegative: IsoDate | null = null;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const events = (byDate.get(date) ?? []).sort(
      (a, b) => Number(a.projected) - Number(b.projected) || (a.direction === b.direction ? b.amountMinor - a.amountMinor : a.direction === 'in' ? -1 : 1),
    );
    const dayIn = events.filter((e) => e.direction === 'in').reduce((s, e) => s + e.amountMinor, 0);
    const dayOut = events.filter((e) => e.direction === 'out').reduce((s, e) => s + e.amountMinor, 0);
    balance += dayIn - dayOut;
    inflow += dayIn;
    outflow += dayOut;
    const counts = date >= input.today || end < input.today;
    if (counts && (lowest === null || balance < lowest.balanceMinor)) lowest = { date, balanceMinor: balance };
    if (date >= input.today && balance < 0 && firstNegative === null) firstNegative = date;
    days.push({ date, inflowMinor: dayIn, outflowMinor: dayOut, events, balanceMinor: balance, isPast: date < input.today, isToday: date === input.today });
  }

  return {
    month: input.month,
    days,
    openingBalanceMinor: input.openingBalanceMinor,
    closingBalanceMinor: balance,
    inflowMinor: inflow,
    outflowMinor: outflow,
    lowest,
    firstNegative,
  };
}

/** Day cells for a month grid starting on Monday: leading nulls pad the first week. */
export function calendarCells<T extends { date: IsoDate }>(days: readonly T[]): (T | null)[] {
  if (days.length === 0) return [];
  const [y, m, d] = days[0].date.split('-').map(Number);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7; // Monday = 0
  const cells: (T | null)[] = [...Array<null>(weekday).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}
