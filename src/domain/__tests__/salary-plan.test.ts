import { salaryPlan } from '../salary-plan';

describe('salary plan', () => {
  it('splits income into fixed costs, goals and free money, without counting paid fixed costs twice', () => {
    const plan = salaryPlan({
      incomeMinor: 6000000, // ₹60,000 salary
      fixedMinor: 2500000, // rent, EMIs, bills
      fixedStillDueMinor: 500000, // ₹5,000 of them still to come
      goalsMinor: 500000,
      spentMinor: 3000000, // ₹30,000 spent, ₹20,000 of it fixed costs
      daysLeft: 10,
    });
    expect(plan).toEqual({
      incomeMinor: 6000000,
      fixedMinor: 2500000,
      goalsMinor: 500000,
      freeMinor: 3000000,
      flexibleSpentMinor: 1000000,
      leftMinor: 2000000,
      perDayMinor: 200000,
      fixedShare: 2500000 / 6000000,
    });
  });

  it('shows overspending, and nothing without income', () => {
    expect(salaryPlan({ incomeMinor: 1000000, fixedMinor: 800000, fixedStillDueMinor: 0, goalsMinor: 0, spentMinor: 1200000, daysLeft: 5 })).toMatchObject({
      leftMinor: -200000,
      perDayMinor: 0,
    });
    expect(salaryPlan({ incomeMinor: 0, fixedMinor: 0, fixedStillDueMinor: 0, goalsMinor: 0, spentMinor: 0, daysLeft: 1 })).toBeNull();
  });
});
