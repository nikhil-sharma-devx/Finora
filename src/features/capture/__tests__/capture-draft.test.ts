import { captureTitle, matchAccount, paymentDraft, sourceLabel } from '../capture-draft';
import { parseNotification } from '../parse-notification';

const accounts = [
  { id: 'hdfc', last4: '1234', archivedAt: null },
  { id: 'icici', last4: '5678', archivedAt: null },
  { id: 'old', last4: '9999', archivedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'cash', last4: null, archivedAt: null },
];

describe('matchAccount', () => {
  it('matches the last 4 digits, or 3 when that is all the SMS gives', () => {
    expect(matchAccount(accounts, '1234')).toBe('hdfc');
    expect(matchAccount(accounts, '678')).toBe('icici');
  });

  it('returns null for no hint, no match, an archived account or several matches', () => {
    expect(matchAccount(accounts, null)).toBeNull();
    expect(matchAccount(accounts, '4321')).toBeNull();
    expect(matchAccount(accounts, '9999')).toBeNull();
    expect(matchAccount([...accounts, { id: 'sbi', last4: '0234', archivedAt: null }], '234')).toBeNull();
  });
});

describe('paymentDraft', () => {
  it('fills the form from an SMS with the learned category and the matching account', () => {
    const payment = parseNotification('Rs.40.00 debited from A/c XX1234 on 28-11-26 to VPA 9876543210@ybl (UPI Ref 412345678901)')!;
    const rules = new Map([['expense:9876543210@ybl', 'cat_transport']]);
    expect(paymentDraft(payment, { rules, accounts, occurredOn: '2026-11-28' })).toEqual({
      kind: 'expense',
      amountMinor: 4000,
      categoryId: 'cat_transport',
      accountId: 'hdfc',
      toAccountId: null,
      note: '9876543210@ybl',
      occurredOn: '2026-11-28',
    });
  });

  it('suggests a category for a known merchant and keeps the payee in the note', () => {
    const payment = parseNotification('Paid ₹349 to Swiggy')!;
    const draft = paymentDraft(payment, { rules: new Map(), accounts, occurredOn: '2026-11-28' });
    expect(draft.note).toBe('Swiggy');
    expect(draft.accountId).toBeNull();
    expect(draft.categoryId).not.toBe('cat_other_income');
  });
});

describe('labels', () => {
  it('title-cases shouted names and keeps UPI IDs', () => {
    expect(captureTitle({ payee: 'RAMESH KUMAR', upiId: null })).toBe('Ramesh Kumar');
    expect(captureTitle({ payee: 'Swiggy', upiId: 'swiggy@ybl' })).toBe('Swiggy');
    expect(captureTitle({ payee: null, upiId: '9876543210@ybl' })).toBe('9876543210@ybl');
  });

  it('names the source app', () => {
    expect(sourceLabel('com.phonepe.app')).toBe('PhonePe');
    expect(sourceLabel('com.google.android.apps.messaging')).toBe('SMS');
    expect(sourceLabel('com.example.bank')).toBe('bank');
  });
});
