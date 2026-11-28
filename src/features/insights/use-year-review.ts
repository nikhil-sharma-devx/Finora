import { listDataYears } from '@/db/insights-repository';
import { listCategories, listTransactions } from '@/db/repository';
import { todayIso } from '@/domain/dates';
import type { Category } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';

import { buildYearReview, type YearReview } from './year-review';

export interface YearReviewData {
  review: YearReview;
  years: number[];
  categories: Map<string, Category>;
}

export function useYearReview(year: number) {
  return useLiveQuery<YearReviewData>(
    async (db) => {
      const [transactions, previousYear, years, categories] = await Promise.all([
        listTransactions(db, { start: `${year}-01-01`, end: `${year}-12-31` }),
        listTransactions(db, { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` }),
        listDataYears(db),
        listCategories(db, { includeArchived: true }),
      ]);
      return {
        review: buildYearReview({ year, transactions, previousYear, today: todayIso() }),
        years,
        categories: new Map(categories.map((c) => [c.id, c])),
      };
    },
    [year],
  );
}
