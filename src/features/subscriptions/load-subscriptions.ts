import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import { addDays, todayIso } from '@/domain/dates';

import { detectRecurring, parseDecisions, summariseSubscriptions, type Decision, type Decisions } from './detect';

export const SUBS_DECISIONS_KEY = 'tool_subs_decisions';

/** Looks back 14 months: enough to see a yearly price rise and to tell a stopped subscription from a running one. */
const LOOKBACK_DAYS = 430;

export async function loadSubscriptions(db: SQLiteDatabase) {
  const today = todayIso();
  const [rows, raw] = await Promise.all([
    db.getAllAsync<{ id: string; note: string; amount_minor: number; occurred_on: string }>(
      `SELECT id, note, amount_minor, occurred_on FROM transactions
       WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on >= ? AND note != ''`,
      [addDays(today, -LOOKBACK_DAYS)],
    ),
    getSetting(db, SUBS_DECISIONS_KEY),
  ]);
  const detected = detectRecurring(
    rows.map((r) => ({ id: r.id, note: r.note, amountMinor: r.amount_minor, occurredOn: r.occurred_on })),
    today,
  );
  const decisions = parseDecisions(raw);
  return { detected, decisions, totals: summariseSubscriptions(detected, decisions) };
}

/** Saves the user's answer for one merchant; passing null forgets it so the merchant is asked about again. */
export async function setDecision(db: SQLiteDatabase, key: string, decision: Decision | null): Promise<Decisions> {
  const next = parseDecisions(await getSetting(db, SUBS_DECISIONS_KEY));
  if (decision === null) delete next[key];
  else next[key] = decision;
  await setSetting(db, SUBS_DECISIONS_KEY, JSON.stringify(next));
  emitLocalChange();
  return next;
}
