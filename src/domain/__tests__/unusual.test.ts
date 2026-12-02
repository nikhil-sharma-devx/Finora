import { findUnusualSpending, type SpendTx } from '../unusual';

const today = '2026-11-29';
let n = 0;
const tx = (occurredOn: string, amountMinor: number, categoryId = 'cat_food', note = 'Swiggy', accountId: string | null = 'bank'): SpendTx => ({
  id: `t${++n}`,
  amountMinor,
  categoryId,
  accountId,
  note,
  occurredOn,
});

/** Eight usual weeks of ₹500 food delivery, one transaction a week. */
const usualWeeks = ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16'].map((d) => tx(d, 50000));
const isCard = (id: string | null) => id === 'hdfc';

describe('unusual spending', () => {
  it('flags a category running well above its usual week', () => {
    const findings = findUnusualSpending([...usualWeeks, tx('2026-11-27', 70000), tx('2026-11-28', 45000)], today, isCard, new Set());
    expect(findings).toEqual([
      { kind: 'category_week', key: 'week:cat_food:2026-11-23', categoryId: 'cat_food', weekMinor: 115000, usualMinor: 50000, ratio: 2.3 },
    ]);
  });

  it('ignores small overshoots and categories with no usual spending', () => {
    expect(findUnusualSpending([...usualWeeks, tx('2026-11-28', 90000)], today, isCard, new Set())).toEqual([]); // 1.8x
    expect(findUnusualSpending([tx('2026-11-28', 900000, 'cat_travel', 'IRCTC')], today, isCard, new Set())).toEqual([]);
  });

  it('flags a large first-time card charge, once per transaction', () => {
    const charge = tx('2026-11-28', 499900, 'cat_shopping', 'POS 4321XXXX CROMA MUMBAI', 'hdfc');
    const [finding] = findUnusualSpending([charge], today, isCard, new Set(['amazon']));
    expect(finding).toMatchObject({ kind: 'new_card_charge', key: `charge:${charge.id}`, amountMinor: 499900 });
    // Known merchant, a small amount, or not a card: nothing.
    expect(findUnusualSpending([charge], today, isCard, new Set(['croma']))).toEqual([]);
    expect(findUnusualSpending([tx('2026-11-28', 150000, 'cat_shopping', 'Croma', 'hdfc')], today, isCard, new Set())).toEqual([]);
    expect(findUnusualSpending([tx('2026-11-28', 499900, 'cat_shopping', 'Croma', 'bank')], today, isCard, new Set())).toEqual([]);
  });
});
