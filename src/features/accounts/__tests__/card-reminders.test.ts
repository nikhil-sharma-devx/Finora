import type { CardBill } from '@/db/accounts-repository';
import type { Account } from '@/domain/types';

import { planCardReminders } from '../card-reminders';

jest.mock('expo-notifications', () => ({ SchedulableTriggerInputTypes: { DATE: 'date' } }));

const card: Account = {
  id: 'c1',
  name: 'ICICI',
  type: 'credit_card',
  institution: '',
  last4: '9876',
  openingBalanceMinor: 0,
  creditLimitMinor: null,
  statementDay: 15,
  dueDay: 5,
  color: '#000',
  balanceAsOf: null,
  balanceSetAt: null,
};

const bill = (overrides: Partial<CardBill>): CardBill => ({
  accountId: 'c1',
  statementDate: '2026-11-15',
  dueDate: '2026-12-05',
  cycleStart: '2026-10-16',
  computedDueMinor: 300000,
  newChargesMinor: 300000,
  totalDueMinor: 300000,
  minDueMinor: null,
  confirmed: false,
  paidMinor: 0,
  status: 'unpaid',
  ...overrides,
});

const NOW = new Date(2026, 10, 27, 12, 0, 0); // 27 Nov 2026, noon local

describe('planCardReminders', () => {
  it('reminds before and on the due date, and on the next statement date', () => {
    const plan = planCardReminders([{ card, bill: bill({ paidMinor: 100000, status: 'partially_paid' }) }], NOW, 'INR');
    expect(plan.map((p) => [p.identifier, p.date, p.hour])).toEqual([
      ['card-c1-before-2026-12-05', '2026-12-02', 10],
      ['card-c1-due-2026-12-05', '2026-12-05', 9],
      ['card-c1-statement-2026-12-15', '2026-12-15', 19],
    ]);
    expect(plan[0].body).toBe('₹2,000.00 is due on Sat, 5 Dec 2026.');
    expect(plan[0].title).toBe('ICICI ••9876 bill due in 3 days');
  });

  it('does not remind about paid bills or moments already past', () => {
    expect(planCardReminders([{ card, bill: bill({ status: 'paid', paidMinor: 300000 }) }], NOW, 'INR').map((p) => p.identifier)).toEqual([
      'card-c1-statement-2026-12-15',
    ]);
    const lateNow = new Date(2026, 11, 5, 9, 30); // after the due-day 9:00 reminder
    expect(planCardReminders([{ card, bill: bill({}) }], lateNow, 'INR').map((p) => p.identifier)).toEqual([
      'card-c1-statement-2026-12-15',
    ]);
  });
});
