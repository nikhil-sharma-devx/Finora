export type InsuranceQuestionId = 'term' | 'health' | 'parents' | 'emergency';
export type Answer = 'yes' | 'no';
export type InsuranceAnswers = Partial<Record<InsuranceQuestionId, Answer>>;

export interface InsuranceQuestion {
  id: InsuranceQuestionId;
  question: string;
  /** Shown when the answer is no or not yet given. */
  why: string;
}

export const INSURANCE_QUESTIONS: readonly InsuranceQuestion[] = [
  {
    id: 'term',
    question: 'Do you have your own term life cover, if anyone depends on your income?',
    why: 'If your parents or family rely on your income, a term plan replaces it for them. It is cheapest when you are young and healthy.',
  },
  {
    id: 'health',
    question: 'Do you have a health policy of your own, beyond what your employer gives?',
    why: 'Employer cover ends when you change or lose a job, often just when a hospital bill hits. A personal policy stays with you.',
  },
  {
    id: 'parents',
    question: 'Are your parents covered by a health policy?',
    why: 'One hospital stay can use up years of savings. Cover for parents is one of the most protective things a first earner can buy.',
  },
  {
    id: 'emergency',
    question: 'Do you have at least 6 months of expenses set aside?',
    why: 'Insurance covers big risks; an emergency fund covers everything else, like a gap between jobs or a repair bill.',
  },
];

export function parseAnswers(raw: string | null): InsuranceAnswers {
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (typeof v !== 'object' || v === null) return {};
    const out: InsuranceAnswers = {};
    for (const q of INSURANCE_QUESTIONS) {
      const a = (v as Record<string, unknown>)[q.id];
      if (a === 'yes' || a === 'no') out[q.id] = a;
    }
    return out;
  } catch {
    return {};
  }
}

/** Questions answered "no", then ones not answered yet. */
export function insuranceGaps(answers: InsuranceAnswers): { missing: InsuranceQuestion[]; unanswered: InsuranceQuestion[] } {
  return {
    missing: INSURANCE_QUESTIONS.filter((q) => answers[q.id] === 'no'),
    unanswered: INSURANCE_QUESTIONS.filter((q) => answers[q.id] === undefined),
  };
}
