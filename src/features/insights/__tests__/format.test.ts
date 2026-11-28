import { compactMinor } from '../format';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

describe('compactMinor', () => {
  it.each([
    [95000, 'INR', '950'],
    [1240000, 'INR', '12.4k'],
    [25000000, 'INR', '2.5L'],
    [1200000000, 'INR', '1.2Cr'],
    [250000000, 'USD', '2.5M'],
    [-340000, 'INR', '−3.4k'],
  ] as const)('%d %s -> %s', (minor, currency, expected) => {
    expect(compactMinor(minor, currency)).toBe(expected);
  });

  it('can add the currency symbol', () => {
    expect(compactMinor(1240000, 'INR', true)).toBe('₹12.4k');
  });
});
