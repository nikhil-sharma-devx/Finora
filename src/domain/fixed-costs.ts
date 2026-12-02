import type { IsoDate } from './dates';
import { emiSchedule, feeForInstalment, type CardEmi } from './emi';
import { occurrencesBetween, type Frequency } from './recurrence';

interface RuleLike {
  id: string;
  kind: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  frequency: Frequency;
  anchorDate: IsoDate;
  endDate: IsoDate | null;
  nextDue: IsoDate | null;
}

export interface FixedCostItem {
  key: string;
  name: string;
  date: IsoDate;
  amountMinor: number;
  source: 'recurring' | 'transfer' | 'card-emi';
}

/**
 * What is really due in `[start, end]`: every active expense and transfer (SIP, savings) rule's occurrences (loan EMIs
 * included, at their real amount) plus each card EMI instalment billed in that window.
 * Unlike an average, a quarterly or yearly bill only counts in the month it falls due.
 */
export function fixedCostsBetween(
  rules: readonly (RuleLike & { name: string })[],
  amountFor: (rule: RuleLike, date: IsoDate) => number,
  cardEmis: readonly { emi: CardEmi; statementDay: number }[],
  start: IsoDate,
  end: IsoDate,
): FixedCostItem[] {
  const items: FixedCostItem[] = [];
  for (const rule of rules) {
    if (rule.kind === 'income' || !rule.nextDue) continue;
    for (const date of occurrencesBetween(rule.anchorDate, rule.frequency, start, end, rule.endDate, 400)) {
      items.push({ key: `${rule.id}:${date}`, name: rule.name, date, amountMinor: amountFor(rule, date), source: rule.kind === 'transfer' ? 'transfer' : 'recurring' });
    }
  }
  for (const { emi, statementDay } of cardEmis) {
    for (const row of emiSchedule(emi, statementDay)) {
      if (row.billDate < start || row.billDate > end) continue;
      items.push({
        key: `${emi.id}:${row.number}`,
        name: emi.name,
        date: row.billDate,
        amountMinor: row.emiMinor + feeForInstalment(emi, row.number),
        source: 'card-emi',
      });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}
