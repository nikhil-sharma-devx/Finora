import { parseAddLink } from '../add-link';

describe('parseAddLink', () => {
  it('accepts a plain amount and note', () => {
    expect(parseAddLink({ amount: '500', note: 'petrol' })).toMatchObject({ kind: 'expense', amount: '500', note: 'petrol' });
  });

  it('drops an amount that is not a plain number', () => {
    expect(parseAddLink({ amount: '5e9' }).amount).toBeUndefined();
    expect(parseAddLink({ amount: '-50' }).amount).toBeUndefined();
    expect(parseAddLink({ amount: '1,000' }).amount).toBeUndefined();
    expect(parseAddLink({ amount: '12.345' }).amount).toBeUndefined();
    expect(parseAddLink({ amount: '250.50' }).amount).toBe('250.50');
  });

  it('treats anything but income as an expense and caps the note', () => {
    expect(parseAddLink({ kind: 'income' }).kind).toBe('income');
    expect(parseAddLink({ kind: 'transfer' }).kind).toBe('expense');
    expect(parseAddLink({ note: 'x'.repeat(500) }).note).toHaveLength(200);
  });
});
