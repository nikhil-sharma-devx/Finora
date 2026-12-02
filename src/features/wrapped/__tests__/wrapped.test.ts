import type { Category, Transaction } from '@/domain/types';

import { buildWrapped, merchantKey } from '../wrapped';

const categories: Category[] = [
  { id: 'cat_food', name: 'Food & Dining', kind: 'expense', icon: 'utensils', color: '#000' },
  { id: 'cat_fuel', name: 'Fuel', kind: 'expense', icon: 'fuel', color: '#000' },
  { id: 'cat_salary', name: 'Salary', kind: 'income', icon: 'briefcase', color: '#000' },
];

let n = 0;
const tx = (kind: Transaction['kind'], amountMinor: number, occurredOn: string, note = '', categoryId: string | null = 'cat_food'): Transaction => ({
  id: `t${n++}`,
  kind,
  amountMinor,
  categoryId: kind === 'transfer' ? null : categoryId,
  accountId: null,
  toAccountId: null,
  note,
  occurredOn,
  occurredTime: null,
  source: 'manual',
  dedupeKey: null,
  createdAt: '',
  updatedAt: '',
});

describe('merchantKey', () => {
  it('groups the same shop together', () => {
    expect(merchantKey('Swiggy Order #4521')).toBe('swiggy order');
    expect(merchantKey('SWIGGY order 99')).toBe('swiggy order');
    expect(merchantKey('123 ###')).toBe('');
  });
});

describe('buildWrapped', () => {
  const list = [
    tx('income', 50_000_00, '2026-01-01', 'Salary', 'cat_salary'),
    tx('expense', 500_00, '2026-01-02', 'Swiggy order 1'),
    tx('expense', 700_00, '2026-01-03', 'Swiggy order 2'),
    tx('expense', 3_000_00, '2026-02-10', 'Petrol', 'cat_fuel'),
    tx('transfer', 9_999_00, '2026-02-11', ''),
    tx('expense', 100_00, '2025-12-31', 'Last year'),
  ];

  it('keeps transfers and other years out of the money totals', () => {
    const w = buildWrapped(2026, list, categories, '2026-12-01');
    // Five entries were logged in 2026 (the transfer included), but it adds nothing to earned or spent.
    expect(w.transactionCount).toBe(5);
    expect(w.earnedMinor).toBe(50_000_00);
    expect(w.spentMinor).toBe(4_200_00);
    expect(w.savedMinor).toBe(45_800_00);
    expect(w.savingsRatePct).toBe(92);
    expect(w.topCategory).toEqual({ name: 'Fuel', totalMinor: 3_000_00 });
    expect(w.topMerchant).toEqual({ name: 'Swiggy Order', count: 2, totalMinor: 1_200_00 });
    expect(w.biggestSpend).toEqual({ note: 'Petrol', amountMinor: 3_000_00, date: '2026-02-10' });
    expect(w.priciestMonth).toEqual({ name: 'Feb', totalMinor: 3_000_00 });
  });

  it('counts days with no spending up to today', () => {
    const w = buildWrapped(2026, list, categories, '2026-01-10');
    // 10 days so far, spent on 3 of them (Jan 2, Jan 3; Feb is in the future)
    expect(w.noSpendDays).toBe(8);
  });

  it('handles a year with no data', () => {
    const w = buildWrapped(2026, [], categories, '2026-12-01');
    expect(w.transactionCount).toBe(0);
    expect(w.savingsRatePct).toBeNull();
    expect(w.topCategory).toBeNull();
    expect(w.busiestWeekday).toBeNull();
    expect(w.biggestSpend).toBeNull();
  });
});
