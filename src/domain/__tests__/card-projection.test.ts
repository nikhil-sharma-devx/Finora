import {
  buildCashFlowMonth,
  cardDueEvents,
  estimateCardSpend,
  isRecurringCardTx,
  projectCardBills,
  type CardHistoryTx,
  type CardSpendEstimate,
  type ProjectableRule,
} from '../cash-flow';
import { cycleContaining, cyclesDueBetween, statementDatesBetween } from '../credit-card';

const CARD = { id: 'hdfc', name: 'HDFC', statementDay: 15, dueDay: 5 };
const isCard = (id: string | null) => id === 'hdfc' || id === 'axis';

let seq = 0;
const tx = (over: Partial<CardHistoryTx>): CardHistoryTx => ({
  id: `t${seq++}`,
  kind: 'expense',
  amountMinor: 1000,
  categoryId: 'cat_food',
  accountId: 'hdfc',
  toAccountId: null,
  note: '',
  occurredOn: '2026-11-01',
  dedupeKey: null,
  ...over,
});

const rule = (over: Partial<ProjectableRule>): ProjectableRule => ({
  id: 'netflix',
  name: 'Netflix',
  kind: 'expense',
  amountMinor: 649,
  categoryId: 'cat_subscriptions',
  accountId: 'hdfc',
  toAccountId: null,
  frequency: 'monthly',
  anchorDate: '2026-01-20',
  endDate: null,
  nextDue: '2026-12-20',
  mode: 'auto',
  ...over,
});

describe('billing cycle helpers', () => {
  it('lists statement dates, clamping short months', () => {
    expect(statementDatesBetween('2027-01-01', '2027-04-30', 31)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(statementDatesBetween('2028-02-01', '2028-03-01', 30)).toEqual(['2028-02-29']); // leap year
    expect(statementDatesBetween('2026-11-15', '2026-11-15', 15)).toEqual(['2026-11-15']);
  });

  it('finds the cycle a date belongs to', () => {
    expect(cycleContaining('2026-11-15', 15)).toEqual({ start: '2026-10-16', end: '2026-11-15' });
    expect(cycleContaining('2026-11-16', 15)).toEqual({ start: '2026-11-16', end: '2026-12-15' });
    expect(cycleContaining('2027-03-01', 31)).toEqual({ start: '2027-03-01', end: '2027-03-31' });
    expect(cycleContaining('2027-02-28', 31)).toEqual({ start: '2027-02-01', end: '2027-02-28' });
  });

  it('finds cycles by due date when the due day falls in the next month', () => {
    expect(cyclesDueBetween('2027-03-01', '2027-04-30', 31, 20)).toEqual([
      { start: '2027-02-01', end: '2027-02-28', dueDate: '2027-03-20' },
      { start: '2027-03-01', end: '2027-03-31', dueDate: '2027-04-20' },
    ]);
  });

  it('handles a due day later than the statement day in the same month, clamped in February', () => {
    expect(cyclesDueBetween('2027-02-01', '2027-03-31', 28, 31)).toEqual([
      { start: '2027-01-29', end: '2027-02-28', dueDate: '2027-02-28' },
      { start: '2027-03-01', end: '2027-03-28', dueDate: '2027-03-31' },
    ]);
  });
});

describe('everyday card spend estimate', () => {
  // today 28 Nov 2026, statement day 15: complete cycles end 15 Nov, 15 Oct and 15 Sep.
  const history: CardHistoryTx[] = [
    // 16 Aug – 15 Sep: 12,000
    tx({ amountMinor: 7000, occurredOn: '2026-08-20' }),
    tx({ amountMinor: 5000, occurredOn: '2026-09-15' }),
    // 16 Sep – 15 Oct: 20,000
    tx({ amountMinor: 20000, occurredOn: '2026-09-16' }),
    // 16 Oct – 15 Nov: 15,000 less a 2,000 refund = 13,000, plus things that must not count
    tx({ amountMinor: 15000, occurredOn: '2026-10-20' }),
    tx({ kind: 'income', categoryId: 'cat_refund', amountMinor: 2000, occurredOn: '2026-11-01' }),
    tx({ amountMinor: 649, occurredOn: '2026-10-20', dedupeKey: 'rec:netflix:2026-10-20' }), // made by the rule
    tx({ amountMinor: 649, categoryId: 'cat_subscriptions', occurredOn: '2026-11-10' }), // the same item entered by hand
    tx({ kind: 'transfer', categoryId: null, accountId: 'bank', toAccountId: 'hdfc', amountMinor: 30000, occurredOn: '2026-11-05' }), // bill payment
    tx({ kind: 'transfer', categoryId: null, toAccountId: 'axis', amountMinor: 7000, occurredOn: '2026-11-06' }), // card-to-card
    tx({ amountMinor: 99999, accountId: 'axis', occurredOn: '2026-11-06' }), // another card
    // The open cycle is not history.
    tx({ amountMinor: 50000, occurredOn: '2026-11-20' }),
  ];
  const base = { card: CARD, transactions: history, rules: [rule({})], isCard, today: '2026-11-28', trackedFrom: '2026-01-01' };

  it('takes the median of the last three complete cycles, without recurring items, payments, card moves or refunds', () => {
    const estimate = estimateCardSpend(base);
    expect(estimate.cycles).toEqual([
      { start: '2026-10-16', end: '2026-11-15', spentMinor: 13000 },
      { start: '2026-09-16', end: '2026-10-15', spentMinor: 20000 },
      { start: '2026-08-16', end: '2026-09-15', spentMinor: 12000 },
    ]);
    expect(estimate.perCycleMinor).toBe(13000);
    expect(estimate.outliersExcluded).toBe(0);
  });

  it('counts cash taken out to a bank account as a charge', () => {
    const withdrawal = tx({ kind: 'transfer', categoryId: null, toAccountId: 'bank', amountMinor: 1000, occurredOn: '2026-11-02' });
    expect(estimateCardSpend({ ...base, transactions: [...history, withdrawal] }).cycles[0].spentMinor).toBe(14000);
  });

  it('recognises recurring items by key or by amount with category or name', () => {
    const rules = [rule({})];
    expect(isRecurringCardTx(tx({ dedupeKey: 'rec:x:2026-01-01' }), rules)).toBe(true);
    expect(isRecurringCardTx(tx({ amountMinor: 649, categoryId: 'cat_subscriptions' }), rules)).toBe(true);
    expect(isRecurringCardTx(tx({ amountMinor: 649, categoryId: 'cat_other', note: ' netflix ' }), rules)).toBe(true);
    expect(isRecurringCardTx(tx({ amountMinor: 650, categoryId: 'cat_subscriptions' }), rules)).toBe(false);
    expect(isRecurringCardTx(tx({ amountMinor: 649, categoryId: 'cat_subscriptions', accountId: 'axis' }), rules)).toBe(false);
  });

  it('leaves out one-off outliers such as a single large purchase', () => {
    const small = ['2026-08-20', '2026-08-25', '2026-09-01', '2026-09-20', '2026-09-25', '2026-10-01', '2026-10-20', '2026-10-25', '2026-11-01'].map((d) =>
      tx({ amountMinor: 4000, occurredOn: d }),
    );
    const laptop = tx({ amountMinor: 900000, occurredOn: '2026-11-02' });
    const estimate = estimateCardSpend({ ...base, transactions: [...small, laptop] });
    expect(estimate.outliersExcluded).toBe(1);
    expect(estimate.cycles.map((c) => c.spentMinor)).toEqual([12000, 12000, 12000]);
    expect(estimate.perCycleMinor).toBe(12000);
  });

  it('a single big cycle does not move the median', () => {
    const estimate = estimateCardSpend({
      ...base,
      transactions: [tx({ amountMinor: 10000, occurredOn: '2026-08-20' }), tx({ amountMinor: 11000, occurredOn: '2026-09-20' }), tx({ amountMinor: 300000, occurredOn: '2026-10-20' })],
    });
    expect(estimate.perCycleMinor).toBe(11000);
  });

  it('never lets refunds make a cycle negative', () => {
    const estimate = estimateCardSpend({ ...base, transactions: [tx({ kind: 'income', amountMinor: 5000, occurredOn: '2026-11-01' })] });
    expect(estimate.cycles[0].spentMinor).toBe(0);
  });

  it('skips cycles before the card was tracked, and has no estimate without history', () => {
    const partial = estimateCardSpend({ ...base, trackedFrom: '2026-09-16' });
    expect(partial.cycles.map((c) => c.end)).toEqual(['2026-11-15', '2026-10-15']);
    expect(partial.perCycleMinor).toBe(16500); // median of two = their mean
    expect(estimateCardSpend({ ...base, trackedFrom: '2026-10-20' })).toEqual({ perCycleMinor: null, cycles: [], outliersExcluded: 0 });
    expect(estimateCardSpend({ ...base, trackedFrom: null }).perCycleMinor).toBeNull();
  });
});

describe('projected card bills', () => {
  const estimate: CardSpendEstimate = {
    perCycleMinor: 13000,
    cycles: [
      { start: '2026-10-16', end: '2026-11-15', spentMinor: 13000 },
      { start: '2026-09-16', end: '2026-10-15', spentMinor: 20000 },
      { start: '2026-08-16', end: '2026-09-15', spentMinor: 12000 },
    ],
    outliersExcluded: 0,
  };
  const project = (over: Partial<Parameters<typeof projectCardBills>[0]> = {}) =>
    projectCardBills({ card: CARD, rules: [rule({})], isCard, estimate, today: '2026-11-28', from: '2026-11-28', to: '2027-03-31', ...over });

  it('projects every future cycle due in the range, plus the rest of the open cycle', () => {
    const dues = project();
    expect(dues.map((d) => [d.label, d.dueDate, d.remainingMinor])).toEqual([
      // Open cycle 16 Nov – 15 Dec: 17 of 30 days still to come; Netflix (20 Dec) is in the next cycle.
      ['HDFC bill, rest of cycle (estimated)', '2027-01-05', 7367],
      ['HDFC bill (estimated)', '2027-02-05', 13649],
      ['HDFC bill (estimated)', '2027-03-05', 13649],
    ]);
    expect(dues.every((d) => d.estimate)).toBe(true);
    expect(dues[1].breakdown).toEqual([
      { label: 'Netflix', amountMinor: 649, estimate: false },
      { label: 'Everyday spending', amountMinor: 13000, estimate: true },
    ]);
    expect(dues[1].basis).toMatch(/median of your last 3 billing cycles/);
  });

  it('does not project the latest generated bill, which is already known', () => {
    expect(project({ from: '2026-12-01', to: '2026-12-31' })).toEqual([]);
  });

  it('only covers the viewed range, even months ahead', () => {
    const dues = project({ from: '2027-06-01', to: '2027-06-30' });
    expect(dues).toHaveLength(1);
    expect(dues[0]).toMatchObject({ dueDate: '2027-06-05', remainingMinor: 13649 });
  });

  it('counts each occurrence of a weekly rule in the cycle, and credits on the card', () => {
    const dues = project({
      from: '2027-02-01',
      to: '2027-02-28',
      rules: [
        rule({ id: 'gym', name: 'Gym', frequency: 'weekly', amountMinor: 500, anchorDate: '2026-12-16', nextDue: '2026-12-16' }),
        rule({ id: 'cb', name: 'Cashback', kind: 'income', amountMinor: 100, anchorDate: '2026-12-25', nextDue: '2026-12-25' }),
        rule({ id: 'move', name: 'Balance transfer', kind: 'transfer', toAccountId: 'axis', amountMinor: 99999 }),
        rule({ id: 'bank-rule', name: 'Rent', accountId: 'bank' }),
      ],
    });
    // Cycle 16 Dec – 15 Jan: Gym on 16, 23, 30 Dec and 6, 13 Jan.
    expect(dues[0].breakdown).toEqual([
      { label: 'Gym ×5', amountMinor: 2500, estimate: false },
      { label: 'Cashback', amountMinor: -100, estimate: false },
      { label: 'Everyday spending', amountMinor: 13000, estimate: true },
    ]);
    expect(dues[0].remainingMinor).toBe(15400);
  });

  it('includes a reminder still waiting to be confirmed in the open cycle', () => {
    const dues = project({ from: '2027-01-01', to: '2027-01-31', rules: [rule({ mode: 'remind', anchorDate: '2026-01-20', nextDue: '2026-11-20' })] });
    expect(dues[0].breakdown?.[0]).toEqual({ label: 'Netflix', amountMinor: 649, estimate: false });
  });

  it('shows only recurring charges without history, and says why', () => {
    const dues = project({ estimate: { perCycleMinor: null, cycles: [], outliersExcluded: 0 }, from: '2027-02-01', to: '2027-02-28' });
    expect(dues[0]).toMatchObject({ remainingMinor: 649, basis: expect.stringMatching(/No full billing cycle/) });
    expect(project({ estimate: { perCycleMinor: null, cycles: [], outliersExcluded: 0 }, rules: [] })).toEqual([]);
  });

  it('handles statement days past the end of short months', () => {
    const card = { id: 'hdfc', name: 'HDFC', statementDay: 31, dueDay: 20 };
    const dues = project({ card, rules: [], today: '2027-02-10', from: '2027-02-10', to: '2027-05-31' });
    expect(dues.map((d) => d.dueDate)).toEqual(['2027-03-20', '2027-04-20', '2027-05-20']);
    // Open cycle 1–28 Feb: 18 of 28 days to come.
    expect(dues[0].remainingMinor).toBe(Math.round((13000 * 18) / 28));
  });

  it('becomes separate, labelled calendar events next to the "so far" bill', () => {
    const dues = project({ from: '2027-01-01', to: '2027-01-31' });
    const events = cardDueEvents([{ cardId: 'hdfc', label: 'HDFC bill (so far)', dueDate: '2027-01-05', remainingMinor: 4000, estimate: true }, ...dues], '2026-11-28');
    expect(new Set(events.map((e) => e.id)).size).toBe(2);
    expect(events[1]).toMatchObject({ kind: 'card_due', estimate: true, projected: true, breakdown: dues[0].breakdown });
    const month = buildCashFlowMonth({ month: '2027-01', today: '2026-11-28', openingBalanceMinor: 20000, events });
    expect(month.days[4]).toMatchObject({ date: '2027-01-05', outflowMinor: 4000 + 7367 });
  });
});
