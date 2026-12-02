/**
 * "Can I afford it?", compared across ways to pay: from your money, in full on a credit card, or on a card
 * EMI. Each option gets a verdict with its own reasons. The cash side reuses `assessAffordability`; this
 * file adds the card limit (against the user's own comfort limit) and what an EMI does to monthly fixed
 * costs. Amounts are in minor units.
 */
import type { AffordabilityResult, Verdict } from './affordability';
import { lastStatementDate, nextStatementDate, dueDateFor, daysBetween } from './credit-card';
import { monthOf, type IsoDate, type MonthKey } from './dates';
import { feeForInstalment, monthlyEmiMinor } from './emi';

export const EMI_OPTION_TENURES = [3, 6, 9, 12, 18, 24] as const;

/** Usual Indian card EMI rate when the user hasn't said (no-cost EMIs are 0%). */
export const DEFAULT_EMI_RATE_BP = 1500;

export interface CardForOption {
  id: string;
  name: string;
  /** Owed now, including running EMIs' unbilled principal. */
  owedMinor: number;
  creditLimitMinor: number | null;
  comfortPct: number;
  statementDay: number | null;
  dueDay: number | null;
}

export interface MonthlyPicture {
  /** Rent, bills, loan EMIs, card EMIs, SIPs...: recurring money going out each month (this month's actual). */
  fixedCostsMinor: number;
  /** Typical monthly income; 0 when unknown. */
  incomeMinor: number;
  /**
   * Projected fixed cost for each of the next few months (this month first). Captures real
   * variation — e.g. EMIs that start mid-tenure, loans that end, instalments the user changed —
   * instead of a flat average. Falls back to a single-month entry when the detail isn't available.
   */
  fixedByMonth?: readonly { monthKey: MonthKey; fixedMinor: number }[];
}

/** How the processing fee on an EMI is settled. */
export type EmiFeeMode = 'first' | 'spread';

export interface OptionReason {
  severity: 'good' | 'warn' | 'bad';
  text: string;
}

export interface CardUse {
  limitMinor: number;
  beforeRatio: number;
  afterRatio: number;
  comfortRatio: number;
  /** Room left under the comfort limit after the purchase (negative = over). */
  comfortRoomAfterMinor: number;
}

export interface EmiPlan {
  tenureMonths: number;
  annualRateBp: number;
  processingFeeMinor: number;
  /** When the processing fee is settled: with the first instalment, or spread across the tenure. */
  feeMode: EmiFeeMode;
  monthlyMinor: number;
  totalInterestMinor: number;
  fixedBeforeMinor: number;
  fixedAfterMinor: number;
  /** Fixed costs as a share of income, before and after; null without income. */
  fixedRatioBefore: number | null;
  fixedRatioAfter: number | null;
  firstDueDate: IsoDate | null;
  /**
   * Per-month fixed cost breakdown while the EMI is running, so the user sees
   * actual variation (first-month fee bump, EMIs that end mid-tenure, etc.)
   * instead of just an average.
   */
  monthlyProjection: readonly { monthKey: MonthKey; fixedMinor: number; extraMinor: number }[];
}

export interface PayOption {
  id: string;
  kind: 'money' | 'card' | 'emi';
  title: string;
  accountId: string | null;
  verdict: Verdict;
  reasons: OptionReason[];
  card?: CardUse;
  /** When the money actually leaves your bank: today, or the card's due date. */
  payDate: IsoDate;
  interestFreeDays?: number;
  emi?: EmiPlan;
}

type Money = (minor: number) => string;

const worst = (verdicts: Verdict[]): Verdict =>
  verdicts.includes('not_advisable') ? 'not_advisable' : verdicts.includes('tight') ? 'tight' : 'comfortable';

const fromReasons = (reasons: OptionReason[]): Verdict =>
  reasons.some((r) => r.severity === 'bad') ? 'not_advisable' : reasons.some((r) => r.severity === 'warn') ? 'tight' : 'comfortable';

/** The bill that will include a purchase made on `date`, and its due date. */
export function cardDueFor(date: IsoDate, statementDay: number, dueDay: number): { statement: IsoDate; due: IsoDate } {
  const statement = lastStatementDate(date, statementDay) === date ? date : nextStatementDate(date, statementDay);
  return { statement, due: dueDateFor(statement, statementDay, dueDay) };
}

export function cardUse(card: CardForOption, amountMinor: number): CardUse | null {
  if (!card.creditLimitMinor) return null;
  const limit = card.creditLimitMinor;
  const comfortMinor = Math.round((limit * card.comfortPct) / 100);
  return {
    limitMinor: limit,
    beforeRatio: card.owedMinor / limit,
    afterRatio: (card.owedMinor + amountMinor) / limit,
    comfortRatio: card.comfortPct / 100,
    comfortRoomAfterMinor: comfortMinor - card.owedMinor - amountMinor,
  };
}

function limitReasons(use: CardUse | null, card: CardForOption, amountMinor: number, money: Money): OptionReason[] {
  if (!use) return [{ severity: 'warn', text: `Add ${card.name}’s credit limit to check how much of it this uses.` }];
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const available = use.limitMinor - card.owedMinor;
  if (amountMinor > available) return [{ severity: 'bad', text: `Only ${money(Math.max(available, 0))} of the limit is free.` }];
  if (use.afterRatio > use.comfortRatio) {
    return [{ severity: 'warn', text: `Limit used goes ${pct(use.beforeRatio)} → ${pct(use.afterRatio)}, past your ${pct(use.comfortRatio)} comfort limit.` }];
  }
  return [{ severity: 'good', text: `Limit used goes ${pct(use.beforeRatio)} → ${pct(use.afterRatio)}, within your ${pct(use.comfortRatio)} comfort limit.` }];
}

/** Fixed costs above this share of income leave little room; above the second, an EMI is not advised. */
const FIXED_TIGHT = 0.4;
const FIXED_TOO_HIGH = 0.55;

export function emiPlan(
  amountMinor: number,
  tenureMonths: number,
  annualRateBp: number,
  processingFeeMinor: number,
  monthly: MonthlyPicture,
  firstDueDate: IsoDate | null,
  feeMode: EmiFeeMode = 'first',
): EmiPlan {
  const monthlyMinor = monthlyEmiMinor(amountMinor, annualRateBp, tenureMonths);
  const income = monthly.incomeMinor > 0 ? monthly.incomeMinor : null;
  const fixedAfter = monthly.fixedCostsMinor + monthlyMinor;

  // Projected fixed cost each month over the tenure, following the real baseline where available.
  // The first month also carries the processing fee (or 1/tenure of it, if spread).
  const baseline =
    monthly.fixedByMonth && monthly.fixedByMonth.length > 0
      ? monthly.fixedByMonth
      : [{ monthKey: firstDueDate ? monthOf(firstDueDate) : ('' as MonthKey), fixedMinor: monthly.fixedCostsMinor }];
  const feeShape = { processingFeeMinor, processingFeeMode: feeMode, tenureMonths: Math.max(tenureMonths, 1) };
  const startIndex = (() => {
    if (!firstDueDate) return 0;
    const target = monthOf(firstDueDate);
    const i = baseline.findIndex((m) => m.monthKey === target);
    return i >= 0 ? i : 0;
  })();
  const monthlyProjection: { monthKey: MonthKey; fixedMinor: number; extraMinor: number }[] = [];
  for (let k = 0; k < tenureMonths; k++) {
    const row = baseline[Math.min(startIndex + k, baseline.length - 1)];
    const feeThisMonth = feeForInstalment(feeShape, k + 1);
    const extra = monthlyMinor + feeThisMonth;
    monthlyProjection.push({ monthKey: row.monthKey, fixedMinor: row.fixedMinor + extra, extraMinor: extra });
  }

  return {
    tenureMonths,
    annualRateBp,
    processingFeeMinor,
    feeMode,
    monthlyMinor,
    totalInterestMinor: Math.max(monthlyMinor * tenureMonths - amountMinor, 0),
    fixedBeforeMinor: monthly.fixedCostsMinor,
    fixedAfterMinor: fixedAfter,
    fixedRatioBefore: income ? monthly.fixedCostsMinor / income : null,
    fixedRatioAfter: income ? fixedAfter / income : null,
    firstDueDate,
    monthlyProjection,
  };
}

export interface PayOptionsInput {
  amountMinor: number;
  today: IsoDate;
  /** Cash check if paid from your money today. */
  cashToday: AffordabilityResult;
  /** Cash check for paying a card bill on a given date (the purchase amount leaving the bank then). */
  cashOn: (date: IsoDate, amountMinor: number) => AffordabilityResult;
  cards: readonly CardForOption[];
  monthly: MonthlyPicture;
  emi: { tenureMonths: number; annualRateBp: number; processingFeeMinor: number; feeMode?: EmiFeeMode };
  money: Money;
  /** Formats a date for the sentences, e.g. "17 Jan". */
  day: (date: IsoDate) => string;
}

function cashReasons(result: AffordabilityResult, money: Money, what: string): OptionReason[] {
  if (result.lowestBalanceMinor === null) return [{ severity: 'warn', text: 'Add your bank and cash accounts to check your balance.' }];
  if (result.lowestBalanceMinor < 0) return [{ severity: 'bad', text: `${what} leaves you ${money(-result.lowestBalanceMinor)} short before your next income.` }];
  if (result.lowestBalanceMinor < result.cushionMinor) {
    return [{ severity: 'warn', text: `${what} leaves only ${money(result.lowestBalanceMinor)} before your next income.` }];
  }
  return [{ severity: 'good', text: `${what} still leaves ${money(result.lowestBalanceMinor)} at the lowest point.` }];
}

export function payOptions(input: PayOptionsInput): PayOption[] {
  const { amountMinor, today, money } = input;
  const options: PayOption[] = [];

  // Your money: the existing full check (budgets, bills before salary, goals).
  const cash = input.cashToday;
  const moneyReasons = cashReasons(cash, money, 'Paying now');
  options.push({
    id: 'money',
    kind: 'money',
    title: 'From your money',
    accountId: null,
    verdict: worst([cash.verdict, fromReasons(moneyReasons)]),
    reasons: moneyReasons,
    payDate: today,
  });

  for (const card of input.cards) {
    const use = cardUse(card, amountMinor);
    const due = card.statementDay && card.dueDay ? cardDueFor(today, card.statementDay, card.dueDay) : null;

    // In full: the bill that includes it is paid from your money on its due date.
    const payDate = due?.due ?? today;
    const fullReasons = [
      ...limitReasons(use, card, amountMinor, money),
      ...(due ? [{ severity: 'good' as const, text: `${daysBetween(today, due.due)} days to pay: it’s on the bill due ${input.day(due.due)}.` }] : []),
      ...cashReasons(input.cashOn(payDate, amountMinor), money, 'Paying the bill'),
    ];
    options.push({
      id: `card:${card.id}`,
      kind: 'card',
      title: card.name,
      accountId: card.id,
      verdict: fromReasons(fullReasons),
      reasons: fullReasons,
      card: use ?? undefined,
      payDate,
      interestFreeDays: due ? daysBetween(today, due.due) : undefined,
    });

    // On EMI: the whole amount still blocks the limit, but only the instalment is due each month.
    const plan = emiPlan(
      amountMinor,
      input.emi.tenureMonths,
      input.emi.annualRateBp,
      input.emi.processingFeeMinor,
      input.monthly,
      due?.due ?? null,
      input.emi.feeMode ?? 'first',
    );
    const emiReasons: OptionReason[] = [...limitReasons(use, card, amountMinor, money)];
    const firstPayment = plan.monthlyProjection[0]?.extraMinor ?? plan.monthlyMinor + plan.processingFeeMinor;
    emiReasons.push(...cashReasons(input.cashOn(payDate, firstPayment), money, 'The first instalment'));
    if (plan.fixedRatioAfter !== null && plan.fixedRatioBefore !== null) {
      const pct = (r: number) => `${Math.round(r * 100)}%`;
      const text = `Fixed costs go ${money(plan.fixedBeforeMinor)} → ${money(plan.fixedAfterMinor)} a month (${pct(plan.fixedRatioBefore)} → ${pct(plan.fixedRatioAfter)} of income).`;
      emiReasons.push({ severity: plan.fixedRatioAfter > FIXED_TOO_HIGH ? 'bad' : plan.fixedRatioAfter > FIXED_TIGHT ? 'warn' : 'good', text });
    } else {
      emiReasons.push({ severity: 'good', text: `Fixed costs go ${money(plan.fixedBeforeMinor)} → ${money(plan.fixedAfterMinor)} a month.` });
    }
    if (plan.totalInterestMinor + plan.processingFeeMinor > 0) {
      emiReasons.push({
        severity: 'warn',
        text: `Costs ${money(plan.totalInterestMinor + plan.processingFeeMinor)} extra in interest and fees over ${plan.tenureMonths} months.`,
      });
    }
    options.push({
      id: `emi:${card.id}`,
      kind: 'emi',
      title: `${card.name} EMI`,
      accountId: card.id,
      verdict: fromReasons(emiReasons),
      reasons: emiReasons,
      card: use ?? undefined,
      payDate,
      emi: plan,
    });
  }
  return options;
}

/** The option to recommend: the first comfortable one, preferring your money, then cards in full, then EMI. */
export function recommendedOption(options: readonly PayOption[]): PayOption | null {
  const rank = { comfortable: 0, tight: 1, not_advisable: 2 } as const;
  const kindRank = { money: 0, card: 1, emi: 2 } as const;
  const sorted = [...options].sort((a, b) => rank[a.verdict] - rank[b.verdict] || kindRank[a.kind] - kindRank[b.kind]);
  return sorted[0] && sorted[0].verdict !== 'not_advisable' ? sorted[0] : null;
}
