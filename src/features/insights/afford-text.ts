import type { Reason, Verdict } from '@/domain/affordability';
import { formatDay } from '@/domain/dates';
import type { IconName } from '@/ui/icon';

export const VERDICT_TEXT: Record<Verdict, { title: string; summary: string; icon: IconName }> = {
  comfortable: { title: 'Comfortable', summary: 'You can afford this without straining your plans.', icon: 'circle-check' },
  tight: { title: 'Tight', summary: 'You can manage it, but it squeezes something. See why below.', icon: 'circle-alert' },
  not_advisable: { title: 'Not advisable', summary: 'This would leave you short. Consider waiting or a smaller amount.', icon: 'circle-alert' },
};

/** One sentence per reason. `money` formats amounts (privacy-aware). */
export function describeReason(reason: Reason, money: (minor: number) => string, categoryName: string | null): string {
  const amount = reason.amountMinor !== undefined ? money(Math.abs(reason.amountMinor)) : '';
  const on = reason.date ? ` on ${formatDay(reason.date)}` : '';
  switch (reason.code) {
    case 'cash_short':
      return `Your accounts would be ${amount} short${on}, before your next income arrives.`;
    case 'cash_low':
      return `Your balance would dip to ${amount}${on}, a thin cushion before your next income.`;
    case 'cash_ok':
      return `Your balance stays at ${amount} or more until your next income.`;
    case 'account_short':
      return `The account you picked only has ${amount}.`;
    case 'card_limit':
      return `Only ${amount} of credit is left on that card.`;
    case 'overall_budget_over':
      return `It takes you ${amount} over your monthly budget.`;
    case 'overall_budget_high':
      return `It uses ${reason.percent}% of your monthly budget, leaving ${amount}.`;
    case 'overall_budget_ok':
      return `Your monthly budget still has ${amount} left after this.`;
    case 'category_budget_over':
      return `It takes ${categoryName ?? 'this category'} ${amount} over its budget.`;
    case 'category_budget_ok':
      return `${categoryName ?? 'The category'} budget still has ${amount} left.`;
    case 'goals_short':
      return `Your goals need ${amount} more this month to stay on pace.`;
    case 'goals_ok':
      return `Your goals stay on pace (${amount} a month).`;
    case 'big_share':
      return `It is ${reason.percent}% of the money in your accounts.`;
    case 'no_accounts':
      return 'Add your bank and cash accounts for a full check of your balance and upcoming bills.';
  }
}
