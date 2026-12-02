import { accountEffect, paidMinor, personKey, remainingMinor, summarizeUdhar, type UdharEntryLike } from '../udhar';

const entry = (over: Partial<UdharEntryLike>): UdharEntryLike => ({ id: 'e', personName: 'Rahul', direction: 'lent', amountMinor: 100000, payments: [], ...over });

describe('udhar', () => {
  it('works out what is left after part-payments', () => {
    const e = entry({ payments: [{ amountMinor: 30000 }, { amountMinor: 20000 }] });
    expect(paidMinor(e)).toBe(50000);
    expect(remainingMinor(e)).toBe(50000);
    expect(remainingMinor(entry({ payments: [{ amountMinor: 100000 }] }))).toBe(0);
  });

  it('totals what you will get and what you will return, grouping one person typed two ways', () => {
    const s = summarizeUdhar([
      entry({ id: '1', personName: 'Rahul', direction: 'lent', amountMinor: 50000 }),
      entry({ id: '2', personName: ' rahul ', direction: 'borrowed', amountMinor: 20000, payments: [{ amountMinor: 5000 }] }),
      entry({ id: '3', personName: 'Asha', direction: 'borrowed', amountMinor: 10000, payments: [{ amountMinor: 10000 }] }),
    ]);
    expect(s.owedToYouMinor).toBe(50000);
    expect(s.youOweMinor).toBe(15000);
    expect(s.people).toHaveLength(1);
    expect(s.people[0]).toMatchObject({ owedToYouMinor: 50000, youOweMinor: 15000 });
    expect(personKey('  Rahul   K ')).toBe('rahul k');
  });

  it('moves money the right way at each step', () => {
    expect(accountEffect('lent', 'start')).toBe('out');
    expect(accountEffect('lent', 'repay')).toBe('in');
    expect(accountEffect('borrowed', 'start')).toBe('in');
    expect(accountEffect('borrowed', 'repay')).toBe('out');
  });
});
