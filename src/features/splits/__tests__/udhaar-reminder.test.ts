import { isUpiId, reminderMessage, upiPayLink } from '../udhaar-message';

describe('udhaar reminder', () => {
  it('builds a UPI pay link with the amount filled in', () => {
    expect(upiPayLink('nikhil@okaxis', 'nikhil', 50000, 'Shared expenses')).toBe(
      'upi://pay?pa=nikhil%40okaxis&pn=nikhil&am=500.00&cu=INR&tn=Shared+expenses',
    );
  });

  it('writes a friendly message, with the pay link only when there is a UPI ID', () => {
    const withLink = reminderMessage({ personName: 'Ramesh', amountMinor: 50000, currency: 'INR', upiId: 'nikhil@okaxis' });
    expect(withLink).toContain('Hi Ramesh, a gentle reminder about the ₹500');
    expect(withLink).toContain('upi://pay?pa=nikhil%40okaxis');
    expect(reminderMessage({ personName: 'Ramesh', amountMinor: 50000, currency: 'INR', upiId: null })).not.toContain('upi://');
  });

  it('recognises UPI IDs', () => {
    expect(isUpiId('9876543210@ybl')).toBe(true);
    expect(isUpiId('name.surname@okhdfcbank')).toBe(true);
    expect(isUpiId('not an id')).toBe(false);
    expect(isUpiId('a@b')).toBe(false);
  });
});
