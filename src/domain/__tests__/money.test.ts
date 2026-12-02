import { minorToPlain, parseAmountToMinor } from '../money';

describe('parseAmountToMinor', () => {
  it.each([
    ['1,234.50', 123450],
    ['₹ 1,23,456', 12345600],
    ['Rs.250', 25000],
    ['INR 99.9', 9990],
    ['(250.00)', -25000],
    ['-250', -25000],
    ['+1,000', 100000],
    ['0.05', 5],
    ['.5', 50],
    ['12.345', 1234],
  ])('parses %s', (input, expected) => {
    expect(parseAmountToMinor(input)).toBe(expected);
  });

  it('accepts numbers from Excel cells', () => {
    expect(parseAmountToMinor(1234.5)).toBe(123450);
    expect(parseAmountToMinor(0.1 + 0.2)).toBe(30);
  });

  it.each(['', '  ', 'abc', '12a', '1.2.3', '--5'])('rejects %p', (input) => {
    expect(parseAmountToMinor(input)).toBeNull();
  });
});

describe('minorToPlain', () => {
  it('formats without floating-point error', () => {
    expect(minorToPlain(123405)).toBe('1234.05');
    expect(minorToPlain(-5)).toBe('-0.05');
  });
});
