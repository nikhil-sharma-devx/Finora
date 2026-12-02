import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import type { IconName } from '@/ui/icon';

/** Home's sections below the month summary, which the user can reorder and hide. */
export const HOME_SECTIONS = [
  { id: 'captures', title: 'Payments to confirm', hint: 'Captured from bank and UPI notifications', icon: 'bell' },
  { id: 'salary', title: 'Salary plan', hint: 'What’s free to spend after fixed costs', icon: 'hand-coins' },
  { id: 'actions', title: 'Quick actions', hint: 'Add, transfer, import, voice', icon: 'zap' },
  { id: 'tools', title: 'Tools', hint: 'Can I afford it?, cash flow', icon: 'zap' },
  { id: 'inhand', title: 'In-hand countdown', hint: 'What is left to spend per day until payday', icon: 'timer' },
  { id: 'caps', title: 'Food delivery cap', hint: 'This week against your weekly limit', icon: 'utensils' },
  { id: 'upcoming', title: 'Coming up', hint: 'Bills and reminders due soon', icon: 'calendar-range' },
  { id: 'insights', title: 'Insights', hint: 'Spending pace and unusual spending', icon: 'sparkles' },
  { id: 'buckets', title: 'Needs, wants & savings', hint: 'How your money splits', icon: 'chart-pie' },
  { id: 'bills', title: 'Card bills to pay', hint: 'Credit card dues', icon: 'credit-card' },
  { id: 'breakdown', title: 'Where it went', hint: 'Spending by category', icon: 'chart-pie' },
  { id: 'accounts', title: 'Money you have', hint: 'Bank, cash and wallet balances', icon: 'wallet' },
  { id: 'recent', title: 'Recent activity', hint: 'Latest transactions', icon: 'receipt' },
] as const satisfies readonly { id: string; title: string; hint: string; icon: IconName }[];

export type HomeSectionId = (typeof HOME_SECTIONS)[number]['id'];

export interface HomeLayoutItem {
  id: HomeSectionId;
  visible: boolean;
}

export const HOME_LAYOUT_KEY = 'home_layout';

export const DEFAULT_HOME_LAYOUT: HomeLayoutItem[] = HOME_SECTIONS.map((s) => ({ id: s.id, visible: true }));

const KNOWN = new Set<string>(HOME_SECTIONS.map((s) => s.id));

/** Reads a saved layout; unknown ids are dropped and sections added in later versions appear (visible) at their default place. */
export function parseHomeLayout(raw: string | null): HomeLayoutItem[] {
  let saved: HomeLayoutItem[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      saved = parsed.filter(
        (x): x is HomeLayoutItem => typeof x === 'object' && x !== null && KNOWN.has((x as HomeLayoutItem).id) && typeof (x as HomeLayoutItem).visible === 'boolean',
      );
    }
  } catch {
    saved = [];
  }
  const seen = new Set(saved.map((x) => x.id));
  const result = [...saved];
  DEFAULT_HOME_LAYOUT.forEach((item, index) => {
    if (seen.has(item.id)) return;
    // Insert a new section after the section that precedes it by default.
    const before = DEFAULT_HOME_LAYOUT[index - 1]?.id;
    const at = before ? result.findIndex((x) => x.id === before) + 1 : 0;
    result.splice(at, 0, item);
  });
  return result;
}

export async function loadHomeLayout(db: SQLiteDatabase): Promise<HomeLayoutItem[]> {
  return parseHomeLayout(await getSetting(db, HOME_LAYOUT_KEY));
}

export async function saveHomeLayout(db: SQLiteDatabase, layout: readonly HomeLayoutItem[]): Promise<void> {
  await setSetting(db, HOME_LAYOUT_KEY, JSON.stringify(layout));
  emitLocalChange();
}

/** Moves the item at `index` by `delta` places (-1 up, +1 down). */
export function moveItem<T>(items: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}
