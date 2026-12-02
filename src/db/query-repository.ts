/**
 * Runs a structured question filter (see src/domain/nl-query.ts) against the
 * local database. Every value is a bound parameter; the only SQL that varies
 * is chosen from fixed fragments below, never from the filter's text.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { QueryFilter, QueryGroupBy } from '@/domain/nl-query';
import type { Transaction } from '@/domain/types';

import { toTransaction, TX_COLUMNS, type TransactionRow } from './repository';

/** Rows shown under the answer. Totals always cover every match, not just these. */
export const QUERY_LIST_LIMIT = 300;
export const QUERY_TOP_LIMIT = 10;
const MAX_IDS = 200;
const MAX_GROUPS = 24;

export interface QueryGroup {
  /** Category id, account id (null = no account / uncategorised) or "YYYY-MM". */
  key: string | null;
  totalMinor: number;
  count: number;
}

export interface QueryResult {
  count: number;
  /** Sum of the matching amounts (only meaningful when the filter has a kind). */
  totalMinor: number;
  expenseMinor: number;
  incomeMinor: number;
  /** Rounded to whole minor units. 0 when nothing matched. */
  avgMinor: number;
  /** The largest single amount among the matches. */
  maxMinor: number;
  groups: QueryGroup[];
  /** Newest first, or largest first for "top". */
  rows: Transaction[];
  /** True when more rows matched than are listed. */
  truncated: boolean;
}

function buildWhere(filter: QueryFilter): { sql: string; params: (string | number)[] } {
  const where = ['t.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  if (filter.kind) {
    where.push('t.kind = ?');
    params.push(filter.kind);
  }
  const categoryIds = filter.categoryIds.slice(0, MAX_IDS);
  if (categoryIds.length > 0) {
    where.push(`t.category_id IN (${categoryIds.map(() => '?').join(', ')})`);
    params.push(...categoryIds);
  }
  const accountIds = filter.accountIds.slice(0, MAX_IDS);
  if (accountIds.length > 0) {
    const marks = accountIds.map(() => '?').join(', ');
    where.push(`(t.account_id IN (${marks}) OR t.to_account_id IN (${marks}))`);
    params.push(...accountIds, ...accountIds);
  }
  if (filter.dateFrom) {
    where.push('t.occurred_on >= ?');
    params.push(filter.dateFrom);
  }
  if (filter.dateTo) {
    where.push('t.occurred_on <= ?');
    params.push(filter.dateTo);
  }
  const text = filter.text?.trim();
  if (text) {
    // Escape LIKE wildcards so "50%" or "a_b" are searched literally.
    const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(`(t.note LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }
  if (filter.minMinor !== null) {
    where.push('t.amount_minor >= ?');
    params.push(filter.minMinor);
  }
  if (filter.maxMinor !== null) {
    where.push('t.amount_minor <= ?');
    params.push(filter.maxMinor);
  }
  return { sql: where.join(' AND '), params };
}

const FROM = 'FROM transactions t LEFT JOIN categories c ON c.id = t.category_id';

const GROUP_KEY: Record<Exclude<QueryGroupBy, 'none'>, string> = {
  category: 't.category_id',
  month: 'substr(t.occurred_on, 1, 7)',
  account: 't.account_id',
};

export async function runQuery(db: SQLiteDatabase, filter: QueryFilter): Promise<QueryResult> {
  const { sql, params } = buildWhere(filter);

  const totals = await db.getFirstAsync<{ n: number; total: number; expense: number; income: number; biggest: number }>(
    `SELECT COUNT(*) AS n,
            COALESCE(SUM(t.amount_minor), 0) AS total,
            COALESCE(SUM(CASE WHEN t.kind = 'expense' THEN t.amount_minor END), 0) AS expense,
            COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount_minor END), 0) AS income,
            COALESCE(MAX(t.amount_minor), 0) AS biggest
     ${FROM} WHERE ${sql}`,
    params,
  );
  const count = totals?.n ?? 0;
  const totalMinor = totals?.total ?? 0;

  let groups: QueryGroup[] = [];
  if (filter.groupBy !== 'none') {
    const key = GROUP_KEY[filter.groupBy];
    const order = filter.groupBy === 'month' ? 'grp' : 'total DESC';
    groups = (
      await db.getAllAsync<{ grp: string | null; total: number; n: number }>(
        `SELECT ${key} AS grp, SUM(t.amount_minor) AS total, COUNT(*) AS n ${FROM} WHERE ${sql}
         GROUP BY grp ORDER BY ${order} LIMIT ${MAX_GROUPS}`,
        params,
      )
    ).map((g) => ({ key: g.grp, totalMinor: g.total, count: g.n }));
  }

  const top = filter.aggregate === 'top';
  const limit = top ? QUERY_TOP_LIMIT : QUERY_LIST_LIMIT;
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS.split(', ').map((c) => `t.${c}`).join(', ')} ${FROM} WHERE ${sql}
     ORDER BY ${top ? 't.amount_minor DESC, t.occurred_on DESC' : 't.occurred_on DESC, t.created_at DESC'} LIMIT ${limit}`,
    params,
  );

  return {
    count,
    totalMinor,
    expenseMinor: totals?.expense ?? 0,
    incomeMinor: totals?.income ?? 0,
    avgMinor: count > 0 ? Math.round(totalMinor / count) : 0,
    maxMinor: totals?.biggest ?? 0,
    groups,
    rows: rows.map(toTransaction),
    truncated: !top && count > rows.length,
  };
}
