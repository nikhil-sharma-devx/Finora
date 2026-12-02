/**
 * Every tool on the Tools hub. Each one is its own screen under `src/app/tools/`, so a tool can be built,
 * changed or removed without touching the others. `href` is the route; the file lives at
 * `src/app/tools/<name>.tsx`.
 */
import type { IconName } from '@/ui/icon';

export type ToolGroupId = 'income' | 'credit' | 'home' | 'habits' | 'fun';

export interface ToolEntry {
  id: string;
  title: string;
  subtitle: string;
  icon: IconName;
  href: string;
  group: ToolGroupId;
}

export const TOOL_GROUPS: readonly { id: ToolGroupId; title: string }[] = [
  { id: 'income', title: 'Your salary & leaks' },
  { id: 'credit', title: 'Credit & wealth' },
  { id: 'home', title: 'Home, rent & family' },
  { id: 'habits', title: 'Habits & goals' },
  { id: 'fun', title: 'Just for fun' },
];

export const TOOLS: readonly ToolEntry[] = [
  { id: 'payslip', title: 'Payslip & tax', subtitle: 'Understand your salary, in-hand vs CTC, TDS', icon: 'file-text', href: '/tools/payslip', group: 'income' },
  { id: 'reimbursements', title: 'Reimbursements', subtitle: 'Office claims you are still waiting for', icon: 'receipt', href: '/tools/reimbursements', group: 'income' },
  { id: 'subscriptions', title: 'Subscriptions', subtitle: 'Recurring payments and what they cost a year', icon: 'repeat', href: '/tools/subscriptions', group: 'income' },
  { id: 'patterns', title: 'Spending patterns', subtitle: 'Weekday vs weekend, busy hours, month-end forecast', icon: 'chart-column', href: '/tools/spending-patterns', group: 'income' },

  { id: 'credit', title: 'Credit health', subtitle: 'Card usage, minimum-due trap, EMI cost, CIBIL', icon: 'credit-card', href: '/tools/credit-health', group: 'credit' },
  { id: 'wealth', title: 'Wealth starter', subtitle: 'Emergency fund, first ₹1 lakh, SIP, insurance, hike plan', icon: 'piggy-bank', href: '/tools/wealth', group: 'credit' },

  { id: 'flatmates', title: 'Rent & flatmates', subtitle: 'Split rent and bills, see who owes whom', icon: 'users-round', href: '/tools/flatmates', group: 'home' },
  { id: 'caps', title: 'Food delivery cap', subtitle: 'Weekly limit for Swiggy, Zomato and Blinkit', icon: 'utensils', href: '/tools/weekly-caps', group: 'home' },
  { id: 'family', title: 'Family & home', subtitle: 'Money sent home, hometown trips, parents gift fund', icon: 'heart-handshake', href: '/tools/family', group: 'home' },

  { id: 'cooldown', title: 'Think it over', subtitle: '24-hour cool-down before an impulse buy', icon: 'hourglass', href: '/tools/cooldown', group: 'habits' },
  { id: 'worth', title: 'Was it worth it?', subtitle: 'Look back on bigger spends, keep a regret list', icon: 'scale', href: '/tools/worth-it', group: 'habits' },
  { id: 'journal', title: 'Weekly journal', subtitle: 'One line every Sunday about money and mood', icon: 'notebook-pen', href: '/tools/journal', group: 'habits' },
  { id: 'goals', title: 'Life goals', subtitle: 'Bike, phone, laptop, escape fund, higher studies', icon: 'target', href: '/tools/life-goals', group: 'habits' },
  { id: 'payday', title: 'Payday ritual', subtitle: 'A 60-second plan when your salary lands', icon: 'calendar-check', href: '/tools/payday', group: 'habits' },

  { id: 'roast', title: 'Roast & memes', subtitle: 'Funny nudges, in Hindi or English', icon: 'laugh', href: '/tools/roast', group: 'fun' },
  { id: 'wrapped', title: 'Finora Wrapped', subtitle: 'Your year in money, shareable', icon: 'party-popper', href: '/tools/wrapped', group: 'fun' },
  { id: 'snapshot', title: 'Year 1 snapshot', subtitle: 'Freeze where you started, look back in 5 years', icon: 'flag', href: '/tools/snapshot', group: 'fun' },
];
