import {
  flatmateBalances,
  loggedDate,
  monthSplitInput,
  nextDueDate,
  parseArrangement,
  parseUpiMap,
  reminderRuleInput,
  settleLink,
  shareBreakdown,
  validateArrangement,
  type RentArrangement,
} from '../rent-split';

const base: RentArrangement = {
  title: 'Rent',
  totalMinor: 1500000,
  myShareMinor: 500000,
  dueDay: 5,
  flatmates: [
    { personId: 'p1', shareMinor: 500000 },
    { personId: 'p2', shareMinor: 500000 },
  ],
  paidBy: 'me',
  accountId: 'acc1',
  ruleId: null,
  logged: {},
};

describe('shareBreakdown', () => {
  it('splits equally and gives leftover paise to you first', () => {
    expect(shareBreakdown(1500000, 2, null)).toEqual({ myShareMinor: 500000, flatmateShares: [500000, 500000] });
    expect(shareBreakdown(10000, 2, null)).toEqual({ myShareMinor: 3334, flatmateShares: [3333, 3333] });
  });

  it('keeps your own share and splits the rest equally', () => {
    expect(shareBreakdown(10000, 2, 4000)).toEqual({ myShareMinor: 4000, flatmateShares: [3000, 3000] });
  });

  it('ignores a share bigger than the total, and returns nothing without flatmates', () => {
    expect(shareBreakdown(10000, 1, 20000)).toEqual({ myShareMinor: 5000, flatmateShares: [5000] });
    expect(shareBreakdown(10000, 0, null)).toEqual({ myShareMinor: 0, flatmateShares: [] });
  });
});

describe('validateArrangement', () => {
  it('accepts a consistent arrangement', () => {
    expect(validateArrangement(base)).toBeNull();
  });

  it('rejects shares that do not add up, bad days, duplicates and unknown payers', () => {
    expect(validateArrangement({ ...base, myShareMinor: 1 })).toMatch(/add up/);
    expect(validateArrangement({ ...base, dueDay: 29 })).toMatch(/day/);
    expect(validateArrangement({ ...base, flatmates: [] })).toMatch(/flatmate/);
    expect(validateArrangement({ ...base, flatmates: [base.flatmates[0], base.flatmates[0]], myShareMinor: 500000 })).toMatch(/twice/);
    expect(validateArrangement({ ...base, paidBy: 'stranger' })).toMatch(/flatmates/);
    expect(validateArrangement({ ...base, title: ' ' })).toMatch(/name/);
  });
});

describe('dates', () => {
  it('never logs a bill in the future', () => {
    expect(loggedDate('2026-12', 5, '2026-12-01')).toBe('2026-12-01');
    expect(loggedDate('2026-12', 5, '2026-12-20')).toBe('2026-12-05');
  });

  it('finds the next due date, rolling over the year', () => {
    expect(nextDueDate(5, '2026-12-01')).toBe('2026-12-05');
    expect(nextDueDate(5, '2026-12-05')).toBe('2026-12-05');
    expect(nextDueDate(5, '2026-12-06')).toBe('2027-01-05');
    expect(nextDueDate(1, '2026-12-20')).toBe('2027-01-01');
  });
});

describe('month entry', () => {
  it('when you pay, records only what you paid for the others', () => {
    const input = monthSplitInput(base, '2026-12', 'cat_rent', '2026-12-06');
    expect(input).toMatchObject({ title: 'Rent Dec 2026', occurredOn: '2026-12-05', totalMinor: 1000000, myShareMinor: 0, paidBy: 'me', accountId: 'acc1', categoryId: 'cat_rent' });
    expect([...input.shares]).toEqual([['p1', 500000], ['p2', 500000]]);
  });

  it('when a flatmate pays, records your share and the full bill', () => {
    const input = monthSplitInput({ ...base, paidBy: 'p1' }, '2026-12', 'cat_rent', '2026-12-06');
    expect(input).toMatchObject({ totalMinor: 1500000, myShareMinor: 500000, paidBy: 'p1', accountId: null });
  });

  it('builds a monthly reminder for your share', () => {
    expect(reminderRuleInput(base, 'cat_rent', '2026-12-06')).toMatchObject({
      name: 'Rent (my share)',
      kind: 'expense',
      amountMinor: 500000,
      frequency: 'monthly',
      anchorDate: '2027-01-05',
      mode: 'remind',
      accountId: 'acc1',
    });
  });
});

describe('storage helpers', () => {
  it('round-trips an arrangement and rejects broken data', () => {
    expect(parseArrangement(JSON.stringify(base))).toEqual(base);
    expect(parseArrangement(null)).toBeNull();
    expect(parseArrangement('')).toBeNull();
    expect(parseArrangement('nope')).toBeNull();
    expect(parseArrangement(JSON.stringify({ ...base, myShareMinor: 1 }))).toBeNull();
  });

  it('keeps only valid UPI ids', () => {
    expect(parseUpiMap(JSON.stringify({ p1: 'rohit@okhdfc', p2: 'not a upi id', p3: 5 }))).toEqual({ p1: 'rohit@okhdfc' });
    expect(parseUpiMap('bad')).toEqual({});
  });

  it('builds a UPI deep link', () => {
    const link = settleLink('rohit@okhdfc', 'Rohit', 50050, 'Rent share');
    expect(link.startsWith('upi://pay?')).toBe(true);
    const params = new URLSearchParams(link.slice('upi://pay?'.length));
    expect(params.get('pa')).toBe('rohit@okhdfc');
    expect(params.get('pn')).toBe('Rohit');
    expect(params.get('am')).toBe('500.50');
    expect(params.get('cu')).toBe('INR');
  });

  it('lists balances with whoever owes you most first', () => {
    const rows = flatmateBalances(
      [
        { id: 'p1', name: 'Rohit', balanceMinor: -100 },
        { id: 'p2', name: 'Ankit', balanceMinor: 500 },
        { id: 'other', name: 'Not a flatmate', balanceMinor: 900 },
      ],
      base,
    );
    expect(rows.map((r) => r.name)).toEqual(['Ankit', 'Rohit']);
  });
});
