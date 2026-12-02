import type { Category, TxKind } from './types';

export const OTHER_EXPENSE_ID = 'cat_other_expense';
export const OTHER_INCOME_ID = 'cat_other_income';

export const DEFAULT_CATEGORIES: readonly Category[] = [
  { id: 'cat_food', name: 'Food & Dining', kind: 'expense', icon: 'utensils', color: '#F97316' },
  { id: 'cat_groceries', name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#84CC16' },
  { id: 'cat_transport', name: 'Transport', kind: 'expense', icon: 'car', color: '#0EA5E9' },
  { id: 'cat_fuel', name: 'Fuel', kind: 'expense', icon: 'fuel', color: '#64748B' },
  { id: 'cat_shopping', name: 'Shopping', kind: 'expense', icon: 'shopping-bag', color: '#EC4899' },
  { id: 'cat_bills', name: 'Bills & Utilities', kind: 'expense', icon: 'receipt', color: '#EAB308' },
  { id: 'cat_rent', name: 'Rent', kind: 'expense', icon: 'house', color: '#8B5CF6' },
  { id: 'cat_health', name: 'Health', kind: 'expense', icon: 'heart-pulse', color: '#EF4444' },
  { id: 'cat_entertainment', name: 'Entertainment', kind: 'expense', icon: 'clapperboard', color: '#A855F7' },
  { id: 'cat_travel', name: 'Travel', kind: 'expense', icon: 'plane', color: '#06B6D4' },
  { id: 'cat_education', name: 'Education', kind: 'expense', icon: 'graduation-cap', color: '#3B82F6' },
  { id: 'cat_emi', name: 'EMI & Loans', kind: 'expense', icon: 'landmark', color: '#B45309' },
  { id: 'cat_investments', name: 'Investments', kind: 'expense', icon: 'trending-up', color: '#10B981' },
  { id: 'cat_transfer_out', name: 'Transfers', kind: 'expense', icon: 'send', color: '#94A3B8' },
  { id: OTHER_EXPENSE_ID, name: 'Other', kind: 'expense', icon: 'circle-ellipsis', color: '#78716C' },

  { id: 'cat_salary', name: 'Salary', kind: 'income', icon: 'briefcase', color: '#0F766E' },
  { id: 'cat_business', name: 'Business', kind: 'income', icon: 'store', color: '#0D9488' },
  { id: 'cat_interest', name: 'Interest', kind: 'income', icon: 'piggy-bank', color: '#14B8A6' },
  { id: 'cat_refund', name: 'Refunds & Cashback', kind: 'income', icon: 'rotate-ccw', color: '#22C55E' },
  { id: 'cat_transfer_in', name: 'Transfers In', kind: 'income', icon: 'hand-coins', color: '#94A3B8' },
  { id: OTHER_INCOME_ID, name: 'Other', kind: 'income', icon: 'circle-ellipsis', color: '#78716C' },
];

interface Rule {
  categoryId: string;
  kind: TxKind;
  pattern: RegExp;
}

/**
 * Keyword rules for Indian merchants and statement narrations.
 * Order matters: the first matching rule wins.
 */
const RULES: readonly Rule[] = [
  { kind: 'income', categoryId: 'cat_salary', pattern: /\b(salary|sal cr|payroll)\b/ },
  { kind: 'income', categoryId: 'cat_interest', pattern: /\b(interest|int\.? ?pd|int\.? ?cr|sb int)\b/ },
  { kind: 'income', categoryId: 'cat_refund', pattern: /\b(refund|reversal|cashback|rev)\b/ },

  { kind: 'expense', categoryId: 'cat_emi', pattern: /\b(emi|loan|nach|ecs)\b/ },
  {
    kind: 'expense',
    categoryId: 'cat_investments',
    pattern: /\b(zerodha|groww|upstox|kuvera|mutual ?fund|sip|nps|ppf|indmoney|coin by zerodha)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_food',
    pattern: /\b(swiggy|zomato|eatsure|domino'?s|mcdonald'?s|kfc|starbucks|pizza hut|burger king|cafe|restaurant|haldiram)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_groceries',
    pattern: /\b(bigbasket|blinkit|zepto|instamart|dmart|jiomart|grofers|more retail|reliance fresh|nature'?s basket)\b/,
  },
  { kind: 'expense', categoryId: 'cat_fuel', pattern: /\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian ?oil|bharat petroleum)\b/ },
  { kind: 'expense', categoryId: 'cat_transport', pattern: /\b(uber|ola|rapido|metro|fastag|namma yatri|blusmart|auto (fare|ride|rickshaw)|rickshaw|autorickshaw|e-?rickshaw|toto|bus fare|bus ticket)\b/ },
  {
    kind: 'expense',
    categoryId: 'cat_travel',
    pattern: /\b(irctc|makemytrip|goibibo|cleartrip|ixigo|indigo|air ?india|akasa|spicejet|oyo|airbnb|redbus)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_shopping',
    pattern: /\b(amazon|flipkart|myntra|ajio|meesho|nykaa|tata ?cliq|croma|reliance digital|decathlon)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_entertainment',
    pattern: /\b(netflix|hotstar|spotify|prime ?video|bookmyshow|pvr|inox|youtube premium|sonyliv|zee5)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_health',
    pattern: /\b(pharmacy|apollo|medplus|1mg|pharmeasy|netmeds|hospital|clinic|diagnostic|practo)\b/,
  },
  {
    kind: 'expense',
    categoryId: 'cat_bills',
    pattern: /\b(airtel|jio|vodafone|bsnl|electricity|bescom|msedcl|tata power|adani electricity|broadband|recharge|bill ?pay|bbps|gas|water bill)\b/,
  },
  { kind: 'expense', categoryId: 'cat_rent', pattern: /\b(rent|nobroker)\b/ },
  { kind: 'expense', categoryId: 'cat_education', pattern: /\b(school|college|university|tuition|udemy|coursera|byju'?s|unacademy)\b/ },
];

export function suggestCategoryId(description: string, kind: TxKind): string {
  const text = description.toLowerCase();
  const rule = RULES.find((r) => r.kind === kind && r.pattern.test(text));
  if (rule) return rule.categoryId;
  return kind === 'expense' ? OTHER_EXPENSE_ID : OTHER_INCOME_ID;
}
