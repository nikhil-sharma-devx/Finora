import { parseQuickLine } from '../quick-line';

const items = (text: string) => parseQuickLine(text).map((i) => [i.note, i.amountMinor / 100]);

describe('several expenses in one line', () => {
  it('reads name-then-amount lists', () => {
    expect(items('chai 20 auto 10 sabzi 60')).toEqual([
      ['chai', 20],
      ['auto', 10],
      ['sabzi', 60],
    ]);
    expect(items('auto 10, metro 40; samosa 15.50')).toEqual([
      ['auto', 10],
      ['metro', 40],
      ['samosa', 15.5],
    ]);
    expect(items('Petrol ₹500 and parking rs 30')).toEqual([
      ['Petrol', 500],
      ['parking', 30],
    ]);
  });

  it('reads amount-first lists', () => {
    expect(items('20 chai 15 samosa')).toEqual([
      ['chai', 20],
      ['samosa', 15],
    ]);
  });

  it('keeps multi-word names and skips nonsense', () => {
    expect(items('vegetable cart 45 auto rickshaw 30')).toEqual([
      ['vegetable cart', 45],
      ['auto rickshaw', 30],
    ]);
    expect(items('')).toEqual([]);
    expect(items('123 456')).toEqual([]);
  });
});
