import type { Account } from '@/domain/types';

import { planImport } from '../plan-import';
import type { StatementLine } from '../types';

const acct = (id: string, type: Account['type'], last4: string | null = null): Account => ({
  id,
  name: id,
  type,
  institution: '',
  last4,
  openingBalanceMinor: 0,
  creditLimitMinor: null,
  statementDay: type === 'credit_card' ? 15 : null,
  dueDay: type === 'credit_card' ? 5 : null,
  color: '#000',
  balanceAsOf: null,
  balanceSetAt: null,
});

const line = (description: string, kind: 'expense' | 'income', amountMinor = 10000): StatementLine => ({
  occurredOn: '2026-11-20',
  kind,
  amountMinor,
  description,
  reference: null,
  dedupeKey: `2026-11-20|${kind}|${amountMinor}|${description}`,
});

const bank = acct('bank', 'bank');
const cash = acct('cash', 'cash');
const icici = acct('icici', 'credit_card', '9876');
const hdfc = acct('hdfc', 'credit_card', '4455');
const all = [bank, cash, icici, hdfc];

describe('planImport', () => {
  it('imports ordinary lines as categorised spending and income in the chosen account', () => {
    const [spend, salary] = planImport([line('UPI/SWIGGY/412300001111', 'expense'), line('SALARY NOV', 'income')], bank, all);
    expect(spend.transaction).toMatchObject({ kind: 'expense', categoryId: 'cat_food', accountId: 'bank', toAccountId: null });
    expect(salary.transaction).toMatchObject({ kind: 'income', categoryId: 'cat_salary', accountId: 'bank' });
    expect(spend.transaction.dedupeKey).toBe(`bank|${spend.line.dedupeKey}`);
  });

  it('turns a card bill paid from the bank into a transfer to the card with matching last 4 digits', () => {
    const [p] = planImport([line('NEFT CC PAYMENT XXXX4455', 'expense')], bank, all);
    expect(p.transferReason).toBe('card_payment');
    expect(p.transaction).toMatchObject({ kind: 'transfer', categoryId: null, accountId: 'bank', toAccountId: 'hdfc' });
  });

  it('leaves the target card empty when it cannot tell which card was paid', () => {
    const [p] = planImport([line('CRED CLUB PAYMENT', 'expense')], bank, all);
    expect(p.transaction).toMatchObject({ kind: 'transfer', accountId: 'bank', toAccountId: null });
  });

  it('uses the only card when there is just one', () => {
    const [p] = planImport([line('CREDIT CARD PAYMENT', 'expense')], bank, [bank, icici]);
    expect(p.transaction.toAccountId).toBe('icici');
  });

  it('records a payment line on a card statement as money into the card', () => {
    const [p] = planImport([line('PAYMENT RECEIVED - THANK YOU', 'income')], icici, all);
    expect(p.transaction).toMatchObject({ kind: 'transfer', accountId: null, toAccountId: 'icici' });
  });

  it('keeps a refund on a card as income, and card purchases as spending on the card', () => {
    const [refund, buy] = planImport([line('REFUND AMAZON', 'income'), line('AMAZON PAY', 'expense')], icici, all);
    expect(refund.transaction).toMatchObject({ kind: 'income', accountId: 'icici' });
    expect(buy.transaction).toMatchObject({ kind: 'expense', categoryId: 'cat_shopping', accountId: 'icici' });
  });

  it('moves ATM withdrawals into the cash account', () => {
    const [p] = planImport([line('ATM CASH WDL MG ROAD', 'expense')], bank, all);
    expect(p.transaction).toMatchObject({ kind: 'transfer', accountId: 'bank', toAccountId: 'cash' });
  });

  it('keeps the old behaviour when no account is chosen', () => {
    const [p] = planImport([line('ATM CASH WDL', 'expense')], null, all);
    expect(p.transaction).toMatchObject({ kind: 'expense', accountId: null });
    expect(p.transaction.dedupeKey).toBe(p.line.dedupeKey);
  });
});
