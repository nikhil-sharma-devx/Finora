import { FESTIVAL_TEXT } from '../../../supabase/functions/assistant/prompts';
import { DEFAULT_CATEGORIES } from '../categories';
import { detectQuestionLanguage, FESTIVAL_DATES, festivalRange, parseLocalQuery, type QueryContext } from '../nl-query';

// Saturday 28 Nov 2026: Diwali 2026 (8 Nov) has passed, Christmas 2026 has not.
const ctx: QueryContext = {
  today: '2026-11-28',
  categories: DEFAULT_CATEGORIES.map(({ id, name, kind }) => ({ id, name, kind })),
  accounts: [
    { id: 'acc-hdfc', name: 'HDFC' },
    { id: 'acc-cash', name: 'Cash' },
  ],
};

const parse = (q: string, today = ctx.today) => parseLocalQuery(q, { ...ctx, today });

describe('Hinglish (romanised Hindi)', () => {
  it('reads a full everyday question', () => {
    const { filter, confident, unknownWords } = parse('pichle mahine khane pe kitna kharcha hua?');
    expect(unknownWords).toEqual([]);
    expect(confident).toBe(true);
    expect(filter).toMatchObject({ kind: 'expense', categoryIds: ['cat_food'], dateFrom: '2026-10-01', dateTo: '2026-10-31', aggregate: 'sum' });
  });

  it('resolves aaj, kal (yesterday when spending is past) and parso', () => {
    expect(parse('aaj kitna kharcha hua').filter).toMatchObject({ dateFrom: '2026-11-28', dateTo: '2026-11-28', aggregate: 'sum' });
    expect(parse('kal ka kharcha').filter).toMatchObject({ dateFrom: '2026-11-27', dateTo: '2026-11-27', kind: 'expense' });
    expect(parse('parso kitna kharch kiya').filter).toMatchObject({ dateFrom: '2026-11-26', dateTo: '2026-11-26' });
    expect(parse('the day before yesterday').filter).toMatchObject({ dateFrom: '2026-11-26' });
  });

  it('does not guess "kal" when the question is about the future', () => {
    const { filter, confident } = parse('kal kitna kharcha hoga');
    expect(filter.dateFrom).toBeNull();
    expect(confident).toBe(false);
  });

  it('understands relative weeks, months and years', () => {
    expect(parse('is hafte ka kharcha').filter).toMatchObject({ dateFrom: '2026-11-23', dateTo: '2026-11-28' });
    expect(parse('pichle hafte petrol').filter).toMatchObject({ dateFrom: '2026-11-16', dateTo: '2026-11-22', categoryIds: ['cat_fuel'] });
    expect(parse('is mahine ka kharcha').filter).toMatchObject({ dateFrom: '2026-11-01', dateTo: '2026-11-28' });
    expect(parse('is saal kiraya kitna gaya').filter).toMatchObject({ dateFrom: '2026-01-01', dateTo: '2026-11-28', categoryIds: ['cat_rent'], aggregate: 'sum' });
    expect(parse('pichle saal ki kamai').filter).toMatchObject({ dateFrom: '2025-01-01', dateTo: '2025-12-31', kind: 'income' });
    expect(parse('pichle 7 din ka kharcha').filter).toMatchObject({ dateFrom: '2026-11-22', dateTo: '2026-11-28' });
  });

  it('reads income words', () => {
    expect(parse('is mahine ki kamai').filter).toMatchObject({ kind: 'income', dateFrom: '2026-11-01' });
    expect(parse('aamdani kitni hui').filter).toMatchObject({ kind: 'income', aggregate: 'sum' });
  });

  it('reads "se zyada", "se kam" and "ke beech" after the number', () => {
    expect(parse('500 se zyada ka kharcha').filter).toMatchObject({ minMinor: 50000, maxMinor: null, kind: 'expense' });
    expect(parse('200 rupaye se kam wale kharche').filter).toMatchObject({ maxMinor: 20000 });
    expect(parse('2 hazaar se jyada').filter).toMatchObject({ minMinor: 200000 });
    expect(parse('1000 aur 5000 ke beech').filter).toMatchObject({ minMinor: 100000, maxMinor: 500000 });
  });

  it('reads counts, biggest and averages', () => {
    expect(parse('is mahine kitni baar swiggy se order kiya').filter).toMatchObject({ aggregate: 'count' });
    expect(parse('sabse bada kharcha is saal').filter).toMatchObject({ aggregate: 'top', kind: 'expense', dateFrom: '2026-01-01' });
    expect(parse('sabse zyada kharcha kahan hua').filter.aggregate).toBe('top');
    expect(parse('khane ka ausat kharcha').filter).toMatchObject({ aggregate: 'avg', categoryIds: ['cat_food'] });
    expect(parse('har mahine ka petrol').filter).toMatchObject({ groupBy: 'month', categoryIds: ['cat_fuel'] });
    expect(parse('is saal category wise kharcha').filter).toMatchObject({ groupBy: 'category', aggregate: 'sum' });
  });

  it('maps Hindi category words to the real categories', () => {
    expect(parse('khana').filter.categoryIds).toEqual(['cat_food']);
    expect(parse('kiraya').filter.categoryIds).toEqual(['cat_rent']);
    expect(parse('dawai').filter.categoryIds).toEqual(['cat_health']);
    expect(parse('sabzi').filter.categoryIds).toEqual(['cat_groceries']);
    expect(parse('bijli ka bill').filter.categoryIds).toEqual(['cat_bills']);
    expect(parse('petrol').filter.categoryIds).toEqual(['cat_fuel']);
    expect(parse('tankhwah').filter.categoryIds).toEqual(['cat_salary']);
  });

  it('reads a merchant before a Hindi postposition', () => {
    const swiggy = parse('swiggy pe kitna kharcha hua is mahine');
    expect(swiggy.filter).toMatchObject({ text: 'swiggy', aggregate: 'sum', kind: 'expense', dateFrom: '2026-11-01' });
    expect(swiggy.confident).toBe(true);
  });

  it('reads an account', () => {
    expect(parse('hdfc card se kitna kharcha').filter.accountIds).toEqual(['acc-hdfc']);
  });
});

describe('Hindi (Devanagari)', () => {
  it('reads a full question', () => {
    const { filter, confident, unknownWords } = parse('पिछले महीने खाने पर कितना खर्च हुआ?');
    expect(unknownWords).toEqual([]);
    expect(confident).toBe(true);
    expect(filter).toMatchObject({ kind: 'expense', categoryIds: ['cat_food'], dateFrom: '2026-10-01', dateTo: '2026-10-31', aggregate: 'sum' });
  });

  it('reads dates', () => {
    expect(parse('आज का खर्च').filter).toMatchObject({ dateFrom: '2026-11-28', dateTo: '2026-11-28' });
    expect(parse('कल का खर्च').filter).toMatchObject({ dateFrom: '2026-11-27' });
    expect(parse('परसों का खर्च').filter).toMatchObject({ dateFrom: '2026-11-26' });
    expect(parse('इस हफ्ते का खर्च').filter).toMatchObject({ dateFrom: '2026-11-23', dateTo: '2026-11-28' });
    expect(parse('इस साल किराये पर कितना खर्च हुआ').filter).toMatchObject({ dateFrom: '2026-01-01', categoryIds: ['cat_rent'], aggregate: 'sum' });
  });

  it('accepts the nukta spelling and Devanagari digits', () => {
    // ज़्यादा written with a precomposed nukta letter and with a combining nukta; ५०० is 500.
    expect(parse('५०० से ज़्यादा का खर्च').filter).toMatchObject({ minMinor: 50000 });
    expect(parse('500 से ज़्यादा').filter).toMatchObject({ minMinor: 50000 });
    expect(parse('1000 से कम').filter).toMatchObject({ maxMinor: 100000 });
  });

  it('maps category words', () => {
    expect(parse('दवाई').filter.categoryIds).toEqual(['cat_health']);
    expect(parse('पेट्रोल').filter.categoryIds).toEqual(['cat_fuel']);
    expect(parse('बिजली').filter.categoryIds).toEqual(['cat_bills']);
  });

  it('is not confident about Devanagari it does not know', () => {
    const { confident, unknownWords } = parse('मेरे दोस्त की शादी का खर्च');
    expect(confident).toBe(false);
    expect(unknownWords).toEqual(expect.arrayContaining(['दोस्त', 'शादी']));
  });
});

describe('festivals', () => {
  it('has a date for every festival and year 2024-2030, in that year', () => {
    for (const key of ['diwali', 'holi', 'dussehra', 'raksha bandhan', 'ganesh chaturthi', 'eid'] as const) {
      for (let y = 2024; y <= 2030; y++) expect(FESTIVAL_DATES[key][y]?.slice(0, 4)).toBe(String(y));
    }
    for (let y = 2024; y <= 2030; y++) {
      const [start, end] = FESTIVAL_DATES.navratri[y];
      expect(start < end).toBe(true);
      // Navratri ends the day before Dussehra.
      expect(festivalRange('dussehra', y)?.from).toBe(new Date(Date.UTC(y, Number(end.slice(5, 7)) - 1, Number(end.slice(8)) + 1)).toISOString().slice(0, 10));
    }
  });

  it('matches the festival table in the assistant prompt', () => {
    const rows: [string, string][] = [
      ['diwali', 'Diwali'],
      ['holi', 'Holi'],
      ['dussehra', 'Dussehra'],
      ['raksha bandhan', 'Raksha Bandhan'],
      ['ganesh chaturthi', 'Ganesh Chaturthi'],
      ['eid', 'Eid al-Fitr'],
    ];
    const line = (label: string) => FESTIVAL_TEXT.split('\n').find((l) => l.startsWith(label)) ?? '';
    for (const [key, label] of rows) {
      const dates = Object.values(FESTIVAL_DATES[key as 'diwali']);
      expect(line(label).match(/\d{4}-\d{2}-\d{2}/g)).toEqual(dates);
    }
    const navratri = Object.values(FESTIVAL_DATES.navratri).flat();
    expect(line('Navratri').match(/\d{4}-\d{2}-\d{2}/g)).toEqual(navratri);
  });

  it('resolves "Diwali week" to the most recent Diwali, 3 days either side', () => {
    const { filter, confident } = parse('how much did I spend on food in diwali week?');
    expect(confident).toBe(true);
    expect(filter).toMatchObject({ categoryIds: ['cat_food'], dateFrom: '2026-11-05', dateTo: '2026-11-11', aggregate: 'sum' });
    expect(parse('week of diwali').filter).toMatchObject({ dateFrom: '2026-11-05', dateTo: '2026-11-11' });
    expect(parse('diwali ke hafte ka kharcha').filter).toMatchObject({ dateFrom: '2026-11-05', dateTo: '2026-11-11' });
  });

  it('uses last year when this year\'s festival is still ahead', () => {
    // On 1 Oct 2026 Diwali 2026 has not happened: use 2025 (20 Oct).
    expect(parse('diwali shopping', '2026-10-01').filter).toMatchObject({ dateFrom: '2025-10-18', dateTo: '2025-10-22', categoryIds: ['cat_shopping'] });
    expect(parse('christmas').filter).toMatchObject({ dateFrom: '2025-12-25', dateTo: '2025-12-25' });
  });

  it('honours an explicit year or this/last/next', () => {
    expect(parse('diwali 2024').filter).toMatchObject({ dateFrom: '2024-10-30', dateTo: '2024-11-03' });
    expect(parse('diwali last year').filter).toMatchObject({ dateFrom: '2025-10-18', dateTo: '2025-10-22' });
    expect(parse("last year's diwali").filter).toMatchObject({ dateFrom: '2025-10-18' });
    expect(parse('pichle saal ki diwali').filter).toMatchObject({ dateFrom: '2025-10-18' });
    expect(parse('holi this year').filter).toMatchObject({ dateFrom: '2026-03-03', dateTo: '2026-03-04' });
    expect(parse('next holi').filter).toMatchObject({ dateFrom: '2027-03-21', dateTo: '2027-03-22' });
  });

  it('knows each festival', () => {
    expect(parse('during navratri').filter).toMatchObject({ dateFrom: '2026-10-11', dateTo: '2026-10-19' });
    expect(parse('नवरात्रि में खर्च').filter).toMatchObject({ dateFrom: '2026-10-11', dateTo: '2026-10-19', kind: 'expense' });
    expect(parse('dussehra').filter).toMatchObject({ dateFrom: '2026-10-20', dateTo: '2026-10-20' });
    expect(parse('rakhi gifts').filter.dateFrom).toBe('2026-08-28');
    expect(parse('raksha bandhan').filter).toMatchObject({ dateFrom: '2026-08-28', dateTo: '2026-08-28' });
    expect(parse('ganesh chaturthi').filter).toMatchObject({ dateFrom: '2026-09-14' });
    expect(parse('eid').filter).toMatchObject({ dateFrom: '2026-03-21', dateTo: '2026-03-21' });
    expect(parse('eid al-fitr 2025').filter).toMatchObject({ dateFrom: '2025-03-31' });
    expect(parse('होली').filter).toMatchObject({ dateFrom: '2026-03-03', dateTo: '2026-03-04' });
    expect(parse('दिवाली पर कितना खर्च हुआ').filter).toMatchObject({ dateFrom: '2026-11-06', dateTo: '2026-11-10', aggregate: 'sum' });
  });

  it('handles Christmas and New Year at any year', () => {
    expect(parse('christmas week 2026').filter).toMatchObject({ dateFrom: '2026-12-22', dateTo: '2026-12-28' });
    expect(parse('christmas eve 2023').filter).toMatchObject({ dateFrom: '2023-12-24', dateTo: '2023-12-24' });
    expect(parse('new year party').filter.dateFrom).toBe('2025-12-31');
    expect(parse("new year's eve 2025").filter).toMatchObject({ dateFrom: '2025-12-31', dateTo: '2025-12-31' });
    expect(parse('naya saal').filter).toMatchObject({ dateFrom: '2025-12-31', dateTo: '2026-01-01' });
  });

  it('does not invent dates outside the table, or for Eid al-Adha', () => {
    expect(parse('diwali 2019').filter.dateFrom).toBeNull();
    expect(parse('diwali 2019').confident).toBe(false);
    expect(parse('eid al adha').filter.dateFrom).toBeNull();
    expect(parse('holiday spending').filter.dateFrom).toBeNull();
  });
});

describe('detectQuestionLanguage', () => {
  it('tells Hindi, Hinglish and English apart', () => {
    expect(detectQuestionLanguage('पिछले महीने कितना खर्च हुआ')).toBe('hi');
    expect(detectQuestionLanguage('pichle mahine kitna kharcha hua')).toBe('hinglish');
    expect(detectQuestionLanguage('How much did I spend last month?')).toBe('en');
  });
});
