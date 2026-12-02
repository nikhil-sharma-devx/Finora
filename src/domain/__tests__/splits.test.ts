import { balancesFromSplit, equalShares, netBalances, splitTransactions, validateSplit, type SplitInput } from '../splits';

const split = (overrides: Partial<SplitInput> = {}): SplitInput => ({
  totalMinor: 120000,
  paidBy: 'me',
  myShareMinor: 40000,
  shares: new Map([
    ['rahul', 40000],
    ['priya', 40000],
  ]),
  ...overrides,
});

describe('equalShares', () => {
  it('adds up exactly, giving leftover paise to the first shares', () => {
    expect(equalShares(100000, 3)).toEqual([33334, 33333, 33333]);
    expect(equalShares(100000, 3).reduce((a, b) => a + b)).toBe(100000);
    expect(equalShares(5, 0)).toEqual([]);
  });
});

describe('validateSplit', () => {
  it('accepts a balanced split', () => {
    expect(validateSplit(split())).toBeNull();
  });
  it.each([
    [{ totalMinor: 0 }, 'total'],
    [{ shares: new Map() }, 'at least one person'],
    [{ myShareMinor: 30000 }, 'add up'],
    [{ myShareMinor: -1, totalMinor: 79999 }, 'negative'],
    [{ paidBy: 'stranger' }, 'part of the split'],
  ])('rejects %p', (overrides, message) => {
    expect(validateSplit(split(overrides as Partial<SplitInput>))).toContain(message);
  });
});

describe('balances and transactions', () => {
  it('when you pay, everyone owes you their share; only your share is spending', () => {
    expect([...balancesFromSplit(split())]).toEqual([
      ['rahul', 40000],
      ['priya', 40000],
    ]);
    expect(splitTransactions(split())).toEqual({ expenseMinor: 40000, lentMinor: 80000 });
  });

  it('when a friend pays, you owe them only your share', () => {
    const paidByRahul = split({ paidBy: 'rahul' });
    expect([...balancesFromSplit(paidByRahul)]).toEqual([['rahul', -40000]]);
    expect(splitTransactions(paidByRahul)).toEqual({ expenseMinor: 40000, lentMinor: 0 });
  });

  it('nets splits and settlements per person', () => {
    const totals = netBalances([
      { personId: 'rahul', deltaMinor: 40000 }, // you paid dinner
      { personId: 'rahul', deltaMinor: -15000 }, // he paid for your cab
      { personId: 'rahul', deltaMinor: -25000 }, // he settled the rest
      { personId: 'priya', deltaMinor: 40000 },
    ]);
    expect([...totals]).toEqual([['priya', 40000]]);
  });
});
