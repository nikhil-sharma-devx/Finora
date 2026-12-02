import { makeMigratedDb } from '@/test-utils/sqlite';

import {
  confirmRecurring,
  contributeToGoal,
  getRecurring,
  learnCategory,
  learnedCategory,
  listGoals,
  listLoans,
  listRecurring,
  loadCategoryRules,
  loanRuleId,
  processDueRecurring,
  saveGoal,
  saveLoan,
  saveRecurring,
  skipRecurring,
  upcomingOccurrences,
} from '../planning-repository';
import { searchTransactions } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const rent = {
  name: 'Rent',
  kind: 'expense' as const,
  amountMinor: 2500000,
  categoryId: 'cat_rent',
  accountId: null,
  toAccountId: null,
  frequency: 'monthly' as const,
  anchorDate: '2026-09-05',
  endDate: null,
  mode: 'auto' as const,
  note: '',
};

describe('recurring rules', () => {
  it('catches up on automatic occurrences exactly once, then waits for the next date', async () => {
    const db = await makeMigratedDb();
    const id = await saveRecurring(db, rent);
    expect(await processDueRecurring(db, '2026-11-28')).toBe(3); // Sep 5, Oct 5, Nov 5
    expect(await processDueRecurring(db, '2026-11-28')).toBe(0); // running again adds nothing
    expect((await getRecurring(db, id))?.nextDue).toBe('2026-12-05');
    expect((await searchTransactions(db, { categoryId: 'cat_rent' })).map((t) => t.occurredOn)).toEqual(['2026-11-05', '2026-10-05', '2026-09-05']);
  });

  it('starts from a chosen date instead of back-filling the past', async () => {
    const db = await makeMigratedDb();
    const id = await saveRecurring(db, rent, undefined, '2026-11-28');
    expect((await getRecurring(db, id))?.nextDue).toBe('2026-12-05');
    expect(await processDueRecurring(db, '2026-11-28')).toBe(0);
  });

  it('confirms or skips reminders and lists what is coming up', async () => {
    const db = await makeMigratedDb();
    const id = await saveRecurring(db, { ...rent, name: 'Electricity', categoryId: 'cat_bills', mode: 'remind', anchorDate: '2026-11-20' });
    const rules = await listRecurring(db);
    expect(upcomingOccurrences(rules, '2026-11-28', '2026-12-31').map((u) => [u.date, u.overdue])).toEqual([
      ['2026-11-20', true],
      ['2026-12-20', false],
    ]);

    await confirmRecurring(db, (await getRecurring(db, id))!, 180000); // actual bill differed
    expect((await searchTransactions(db, { categoryId: 'cat_bills' }))[0]).toMatchObject({ amountMinor: 180000, occurredOn: '2026-11-20' });
    expect((await getRecurring(db, id))?.nextDue).toBe('2026-12-20');

    await skipRecurring(db, (await getRecurring(db, id))!);
    expect((await getRecurring(db, id))?.nextDue).toBe('2027-01-20');
    expect(await processDueRecurring(db, '2027-02-01')).toBe(0); // reminders never add by themselves
  });

  it('stops at the end date', async () => {
    const db = await makeMigratedDb();
    const id = await saveRecurring(db, { ...rent, endDate: '2026-10-31' });
    expect(await processDueRecurring(db, '2026-11-28')).toBe(2);
    expect((await getRecurring(db, id))?.nextDue).toBeNull();
  });
});

describe('daily recurring items', () => {
  it('records a daily auto item for each missed day', async () => {
    const db = await makeMigratedDb();
    await saveRecurring(db, { ...rent, name: 'Milk', amountMinor: 6000, categoryId: 'cat_groceries', frequency: 'daily', anchorDate: '2026-11-25' });
    expect(await processDueRecurring(db, '2026-11-28')).toBe(4); // 25th to 28th
    expect(await processDueRecurring(db, '2026-11-28')).toBe(0);
  });

  it('a daily reminder only asks about today, not every missed day', async () => {
    const db = await makeMigratedDb();
    await saveRecurring(db, { ...rent, name: 'Auto', amountMinor: 1000, categoryId: 'cat_transport', frequency: 'daily', mode: 'remind', anchorDate: '2026-11-20' });
    const items = upcomingOccurrences(await listRecurring(db), '2026-11-28', '2026-11-30');
    expect(items.map((u) => [u.date, u.overdue])).toEqual([
      ['2026-11-28', false],
      ['2026-11-29', false],
      ['2026-11-30', false],
    ]);
  });
});

describe('learned categories', () => {
  it('remembers a merchant once the user picks its category', async () => {
    const db = await makeMigratedDb();
    await learnCategory(db, 'UPI/DR/412345678901/BLUE TOKAI/YESB/bluetokai@ybl/Pay', 'expense', 'cat_food');
    const rules = await loadCategoryRules(db);
    expect(learnedCategory(rules, 'UPI/DR/499999999999/BLUE TOKAI/HDFC/bluetokai@ybl/Pay', 'expense')).toBe('cat_food');
    expect(learnedCategory(rules, 'bluetokai@ybl refund', 'income')).toBeNull();
  });
});

describe('goals and loans', () => {
  it('tracks savings towards a goal', async () => {
    const db = await makeMigratedDb();
    const id = await saveGoal(db, { name: 'Goa trip', icon: 'plane', color: '#0EA5E9', targetMinor: 5000000, targetDate: '2027-03-01', savedMinor: 0 });
    await contributeToGoal(db, id, 1500000);
    await contributeToGoal(db, id, -2000000); // never below zero
    expect((await listGoals(db))[0].savedMinor).toBe(0);
    await contributeToGoal(db, id, 1500000);
    expect((await listGoals(db))[0].savedMinor).toBe(1500000);
  });

  it('creates an EMI reminder for a loan, from today on', async () => {
    const db = await makeMigratedDb();
    const id = await saveLoan(
      db,
      { name: 'Car loan', lender: 'HDFC', principalMinor: 100000000, annualRateBp: 1000, tenureMonths: 60, firstEmiDate: '2026-01-05', accountId: null, processingFeeMinor: 0, processingFeeMode: 'first' },
      '2026-11-28',
    );
    const [loan] = await listLoans(db, '2026-11-28');
    expect(loan.status.paidInstallments).toBe(11);
    const emi = await getRecurring(db, loanRuleId(id));
    expect(emi).toMatchObject({ mode: 'remind', nextDue: '2026-12-05', endDate: '2030-12-05', categoryId: 'cat_emi' });
    expect(Math.round(emi!.amountMinor / 100)).toBe(21247);
  });
});
