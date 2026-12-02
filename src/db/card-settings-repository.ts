import type { SQLiteDatabase } from 'expo-sqlite';

import type { IsoDate } from '@/domain/dates';
import type { CardSettings } from '@/domain/card-rewards';

import { emitLocalChange } from './changes';

const now = () => new Date().toISOString();

interface Row {
  id: string;
  comfort_limit_pct: number | null;
  reward_points: number | null;
  reward_points_as_of: IsoDate | null;
  earn_rate_x100: number | null;
  point_value_x100: number | null;
  expiring_points: number | null;
  points_expire_on: IsoDate | null;
}

const toSettings = (r: Row): CardSettings => ({
  accountId: r.id,
  comfortLimitPct: r.comfort_limit_pct,
  rewardPoints: r.reward_points,
  rewardPointsAsOf: r.reward_points_as_of,
  earnRateX100: r.earn_rate_x100,
  pointValueX100: r.point_value_x100,
  expiringPoints: r.expiring_points,
  pointsExpireOn: r.points_expire_on,
});

export const EMPTY_CARD_SETTINGS = (accountId: string): CardSettings => ({
  accountId,
  comfortLimitPct: null,
  rewardPoints: null,
  rewardPointsAsOf: null,
  earnRateX100: null,
  pointValueX100: null,
  expiringPoints: null,
  pointsExpireOn: null,
});

const COLUMNS = `id, comfort_limit_pct, reward_points, reward_points_as_of, earn_rate_x100, point_value_x100, expiring_points, points_expire_on`;

/** Settings of every card that has any, keyed by the card's account id. */
export async function listCardSettings(db: SQLiteDatabase): Promise<Map<string, CardSettings>> {
  const rows = await db.getAllAsync<Row>(`SELECT ${COLUMNS} FROM card_settings WHERE deleted_at IS NULL`);
  return new Map(rows.map((r) => [r.id, toSettings(r)]));
}

export async function getCardSettings(db: SQLiteDatabase, accountId: string): Promise<CardSettings> {
  const row = await db.getFirstAsync<Row>(`SELECT ${COLUMNS} FROM card_settings WHERE id = ? AND deleted_at IS NULL`, [accountId]);
  return row ? toSettings(row) : EMPTY_CARD_SETTINGS(accountId);
}

/** Saves the given fields of a card's settings; fields left out keep their value. */
export async function saveCardSettings(db: SQLiteDatabase, accountId: string, changes: Partial<Omit<CardSettings, 'accountId'>>): Promise<void> {
  const next = { ...(await getCardSettings(db, accountId)), ...changes };
  if (next.comfortLimitPct !== null && !(Number.isInteger(next.comfortLimitPct) && next.comfortLimitPct >= 1 && next.comfortLimitPct <= 100)) {
    throw new Error('Choose a comfort limit from 1% to 100%.');
  }
  for (const n of [next.rewardPoints, next.expiringPoints]) {
    if (n !== null && !(Number.isInteger(n) && n >= 0)) throw new Error('Points must be a whole number, 0 or more.');
  }
  const t = now();
  await db.runAsync(
    `INSERT INTO card_settings (${COLUMNS}, created_at, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)
     ON CONFLICT (id) DO UPDATE SET comfort_limit_pct = excluded.comfort_limit_pct, reward_points = excluded.reward_points,
       reward_points_as_of = excluded.reward_points_as_of, earn_rate_x100 = excluded.earn_rate_x100,
       point_value_x100 = excluded.point_value_x100, expiring_points = excluded.expiring_points,
       points_expire_on = excluded.points_expire_on, updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
    [
      accountId,
      next.comfortLimitPct,
      next.rewardPoints,
      next.rewardPointsAsOf,
      next.earnRateX100,
      next.pointValueX100,
      next.expiringPoints,
      next.pointsExpireOn,
      t,
      t,
    ],
  );
  emitLocalChange();
}

/** Card spending (purchases, not payments) since a date: what earns reward points. */
export async function cardSpendSinceMinor(db: SQLiteDatabase, accountId: string, since: IsoDate): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount_minor) AS total FROM transactions
     WHERE account_id = ? AND kind = 'expense' AND deleted_at IS NULL AND occurred_on > ? AND category_id IS NOT 'cat_emi'`,
    [accountId, since],
  );
  return row?.total ?? 0;
}
