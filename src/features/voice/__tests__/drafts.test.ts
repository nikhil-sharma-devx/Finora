import { decodeDrafts, encodeDrafts, sanitizeDrafts, type TxDraft } from '../drafts';

const ctx = {
  today: '2026-11-28',
  categories: [
    { id: 'cat_food', name: 'Food', kind: 'expense' as const },
    { id: 'cat_salary', name: 'Salary', kind: 'income' as const },
  ],
  accounts: [
    { id: 'cash', name: 'Cash' },
    { id: 'hdfc', name: 'HDFC' },
  ],
};

describe('voice drafts', () => {
  it('keeps known ids, drops unknown ones and drafts without an amount', () => {
    const drafts = sanitizeDrafts(
      [
        { kind: 'expense', amountMinor: 2000, categoryId: 'cat_food', accountId: 'cash', note: 'Chai', occurredOn: '2026-11-28' },
        { kind: 'expense', amountMinor: 4000, categoryId: 'cat_salary', accountId: 'nope', note: 'Metro', occurredOn: 'yesterday' },
        { kind: 'transfer', amountMinor: 500000, categoryId: 'cat_food', accountId: 'hdfc', toAccountId: 'hdfc', note: '' },
        { kind: 'expense', amountMinor: 0, categoryId: 'cat_food' },
        { kind: 'expense', amountMinor: 12.5, categoryId: 'cat_food' },
        'junk',
      ],
      ctx,
    );
    expect(drafts).toEqual([
      { kind: 'expense', amountMinor: 2000, categoryId: 'cat_food', accountId: 'cash', toAccountId: null, note: 'Chai', occurredOn: '2026-11-28' },
      // An income category on an expense is not trusted; the form suggests one instead.
      { kind: 'expense', amountMinor: 4000, categoryId: null, accountId: null, toAccountId: null, note: 'Metro', occurredOn: '2026-11-28' },
      { kind: 'transfer', amountMinor: 500000, categoryId: null, accountId: 'hdfc', toAccountId: null, note: '', occurredOn: '2026-11-28' },
    ]);
    expect(sanitizeDrafts(undefined, ctx)).toEqual([]);
  });

  it('round-trips through a route param and rejects malformed params', () => {
    const drafts: TxDraft[] = [
      { kind: 'income', amountMinor: null, categoryId: 'cat_salary', accountId: 'hdfc', toAccountId: 'x', note: 'Salary', occurredOn: '2026-11-01' },
    ];
    expect(decodeDrafts(encodeDrafts(drafts), '2026-11-28')).toEqual([{ ...drafts[0], toAccountId: null }]);
    expect(decodeDrafts('{not json', '2026-11-28')).toEqual([]);
    expect(decodeDrafts('{"a":1}', '2026-11-28')).toEqual([]);
    expect(decodeDrafts(undefined, '2026-11-28')).toEqual([]);
  });
});
