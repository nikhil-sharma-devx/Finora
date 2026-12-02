/** Pure rules for the Family & home tool: financial years, festival presets, goal maths. No I/O. */
import { daysBetween } from '@/domain/credit-card';
import { addDays, type IsoDate } from '@/domain/dates';

const pad = (n: number) => String(n).padStart(2, '0');

/** The Indian financial year (1 April to 31 March) containing `today`, with its label like "2026-27". */
export function fyRange(today: IsoDate): { start: IsoDate; end: IsoDate; label: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return { start: `${startYear}-04-01`, end: `${startYear + 1}-03-31`, label: `${startYear}-${pad((startYear + 1) % 100)}` };
}

/** 1 January of this year up to today. */
export function yearToDate(today: IsoDate): { start: IsoDate; end: IsoDate } {
  return { start: `${today.slice(0, 4)}-01-01`, end: today };
}

export interface Festival {
  id: string;
  name: string;
  /** Roughly when it falls. The real date moves every year, so the target date can always be changed. */
  month: number;
  day: number;
}

export const FESTIVALS: readonly Festival[] = [
  { id: 'diwali', name: 'Diwali', month: 11, day: 1 },
  { id: 'chhath', name: 'Chhath', month: 11, day: 7 },
  { id: 'holi', name: 'Holi', month: 3, day: 15 },
  { id: 'rakhi', name: 'Raksha Bandhan', month: 8, day: 15 },
  { id: 'lohri', name: 'Lohri', month: 1, day: 13 },
];

/** The next time the festival comes round, at least `minDaysAhead` days from today (so there is time to save). */
export function nextFestivalDate(festival: Festival, today: IsoDate, minDaysAhead = 14): IsoDate {
  const earliest = addDays(today, minDaysAhead);
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-${pad(festival.month)}-${pad(festival.day)}`;
  return thisYear >= earliest ? thisYear : `${year + 1}-${pad(festival.month)}-${pad(festival.day)}`;
}

export interface GoalProgress {
  targetMinor: number;
  savedMinor: number;
  targetDate: IsoDate | null;
}

/** How much to set aside each month to reach the goal on time, or null without a date. Same rule as the Goals tab. */
export function monthlyNeeded(goal: GoalProgress, today: IsoDate): number | null {
  if (!goal.targetDate) return null;
  const months = Math.max(Math.ceil(daysBetween(today, goal.targetDate) / 30.44), 1);
  return Math.ceil(Math.max(goal.targetMinor - goal.savedMinor, 0) / months);
}

export function progressRatio(goal: GoalProgress): number {
  return goal.targetMinor > 0 ? Math.min(goal.savedMinor / goal.targetMinor, 1) : 0;
}

export type FamilyGoalRole = 'hometown' | 'parents';

export interface FamilyGoalIds {
  hometown: string[];
  parents: string[];
}

export function parseFamilyGoalIds(raw: string | null): FamilyGoalIds {
  const empty: FamilyGoalIds = { hometown: [], parents: [] };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Partial<FamilyGoalIds>;
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string') : []);
    return { hometown: ids(v.hometown), parents: ids(v.parents) };
  } catch {
    return empty;
  }
}

export function withGoalId(current: FamilyGoalIds, role: FamilyGoalRole, id: string): FamilyGoalIds {
  return { ...current, [role]: [...current[role].filter((x) => x !== id), id] };
}

export interface GoalPreset {
  name: string;
  icon: string;
  color: string;
}

export const PARENT_PRESETS: readonly GoalPreset[] = [
  { name: 'Take mom-dad on a trip', icon: 'plane', color: '#0EA5E9' },
  { name: 'Gift for dad', icon: 'gift', color: '#8B5CF6' },
  { name: 'Gift for mom', icon: 'heart', color: '#EC4899' },
];

export const HOMETOWN_COLOR = '#F97316';
