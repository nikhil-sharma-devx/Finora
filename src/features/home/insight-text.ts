import type { Insight } from '@/domain/insights';
import type { Category } from '@/domain/types';
import type { IconName } from '@/ui/icon';

function averageLabel(months: number | undefined): string {
  return months && months > 1 ? `your ${months}-month average` : 'last month';
}

/** Turns an insight into a short sentence and an icon. `money` formats amounts (privacy-aware). */
export function describeInsight(
  insight: Insight,
  categories: ReadonlyMap<string, Category>,
  money: (minor: number) => string,
): { icon: IconName; title: string; detail: string } {
  const name = insight.categoryId ? (categories.get(insight.categoryId)?.name ?? 'A category') : '';
  const amount = insight.amountMinor !== undefined ? money(insight.amountMinor) : '';
  switch (insight.kind) {
    case 'spike':
      return { icon: 'trending-up', title: `${name} is up ${insight.percent}% vs ${averageLabel(insight.months)}`, detail: `${amount} so far this month.` };
    case 'drop':
      return { icon: 'circle-check', title: `${name} is down ${insight.percent}% vs ${averageLabel(insight.months)}`, detail: `Only ${amount} so far. Nice.` };
    case 'pace':
      return insight.percent! > 0
        ? { icon: 'circle-alert', title: `On track to spend ${amount} this month`, detail: `${insight.percent}% more than your recent average.` }
        : { icon: 'piggy-bank', title: `On track to spend ${amount} this month`, detail: `${-insight.percent!}% less than your recent average.` };
    case 'top_category':
      return { icon: 'chart-pie', title: `${name} is your biggest spend`, detail: `${amount}, ${insight.percent}% of this month.` };
    case 'no_spend_days':
      return { icon: 'sparkles', title: `${insight.days} no-spend days this month`, detail: 'Days with no spending add up.' };
  }
}
