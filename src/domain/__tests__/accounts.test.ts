import { availableCreditMinor, netWorth, outstandingMinor, transferHint } from '../accounts';
import type { AccountWithBalance } from '../types';

const account = (overrides: Partial<AccountWithBalance>): AccountWithBalance => ({
  id: 'a',
  name: 'A',
  type: 'bank',
  institution: '',
  last4: null,
  openingBalanceMinor: 0,
  creditLimitMinor: null,
  statementDay: null,
  dueDay: null,
  color: '#000',
  balanceAsOf: null,
  balanceSetAt: null,
  balanceMinor: 0,
  ...overrides,
});

describe('netWorth', () => {
  it('subtracts card debt from bank, cash and wallet balances', () => {
    const result = netWorth([
      account({ type: 'bank', balanceMinor: 5000000 }),
      account({ type: 'cash', balanceMinor: 200000 }),
      account({ type: 'credit_card', balanceMinor: -1500000 }),
      account({ type: 'credit_card', balanceMinor: 30000 }), // card in credit after a refund
    ]);
    expect(result).toEqual({ assetsMinor: 5230000, cardDebtMinor: 1500000, loanDebtMinor: 0, netMinor: 3730000 });
    expect(netWorth([account({ type: 'bank', balanceMinor: 100 })], 40).netMinor).toBe(60);
  });
});

describe('credit card helpers', () => {
  it('reports outstanding and available credit', () => {
    const card = account({ type: 'credit_card', balanceMinor: -4000000, creditLimitMinor: 10000000 });
    expect(outstandingMinor(card)).toBe(4000000);
    expect(availableCreditMinor(card)).toBe(6000000);
    expect(availableCreditMinor(account({ type: 'credit_card' }))).toBeNull();
  });
});

describe('transferHint', () => {
  it.each([
    ['PAYMENT RECEIVED - THANK YOU', 'in', 'credit_card', 'card_payment'],
    ['BBPS Payment received', 'in', 'credit_card', 'card_payment'],
    ['CRED CLUB HDFC CARD', 'out', 'bank', 'card_payment'],
    ['NEFT CC PAYMENT ICICI', 'out', 'bank', 'card_payment'],
    ['ATM CASH WDL MG ROAD', 'out', 'bank', 'cash_withdrawal'],
    ['NWD-412312341234-ATM', 'out', null, 'cash_withdrawal'],
    ['SWIGGY BANGALORE', 'out', 'credit_card', null],
    ['REFUND AMAZON', 'in', 'credit_card', null],
    ['PAYMENT RECEIVED', 'out', 'credit_card', null],
  ] as const)('%s (%s, %s) -> %s', (description, direction, type, expected) => {
    expect(transferHint(description, direction, type)?.kind ?? null).toBe(expected);
  });
});
