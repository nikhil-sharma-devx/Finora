/**
 * Natural-language questions about spending ("food last month", "biggest
 * expenses this year") become a structured filter that is executed locally
 * with parameterised SQL (see src/db/query-repository.ts).
 *
 * This file holds the filter type, an offline parser for common phrasing, a
 * validator for filters that come back from the AI, and a plain-language
 * description of a filter. It is pure: no React, no database, no network.
 */
import { addDays, isValidYmd, monthRange, MONTH_NAMES, type IsoDate } from './dates';
import type { CategoryKind, TxKind } from './types';

export type QueryAggregate = 'list' | 'sum' | 'count' | 'avg' | 'top';
export type QueryGroupBy = 'none' | 'category' | 'month' | 'account';

export const QUERY_AGGREGATES: readonly QueryAggregate[] = ['list', 'sum', 'count', 'avg', 'top'];
export const QUERY_GROUP_BYS: readonly QueryGroupBy[] = ['none', 'category', 'month', 'account'];

export interface QueryFilter {
  kind: TxKind | null;
  categoryIds: string[];
  accountIds: string[];
  /** Inclusive. */
  dateFrom: IsoDate | null;
  /** Inclusive. */
  dateTo: IsoDate | null;
  /** Matched against the note and category name. */
  text: string | null;
  minMinor: number | null;
  maxMinor: number | null;
  aggregate: QueryAggregate;
  groupBy: QueryGroupBy;
}

export interface QueryContext {
  today: IsoDate;
  categories: readonly { id: string; name: string; kind: CategoryKind }[];
  accounts: readonly { id: string; name: string }[];
}

export const EMPTY_FILTER: QueryFilter = {
  kind: null,
  categoryIds: [],
  accountIds: [],
  dateFrom: null,
  dateTo: null,
  text: null,
  minMinor: null,
  maxMinor: null,
  aggregate: 'list',
  groupBy: 'none',
};

/** Limits shared with the assistant Edge Function. */
export const MAX_QUESTION_LENGTH = 300;
export const MAX_FILTER_TEXT = 60;
const MAX_AMOUNT_MINOR = 1e13;

// ---------------------------------------------------------------- dates

const pad = (n: number) => String(n).padStart(2, '0');

function parts(iso: IsoDate): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

/** Monday of the week containing `iso`. */
export function startOfWeek(iso: IsoDate): IsoDate {
  const [y, m, d] = parts(iso);
  const weekday = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  return addDays(iso, -((weekday + 6) % 7));
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = parts(value);
  return isValidYmd(y, m, d);
}

const MONTHS: readonly [RegExp, number][] = [
  [/^jan(uary)?$/, 1],
  [/^feb(ruary)?$/, 2],
  [/^mar(ch)?$/, 3],
  [/^apr(il)?$/, 4],
  [/^may$/, 5],
  [/^june?$/, 6],
  [/^july?$/, 7],
  [/^aug(ust)?$/, 8],
  [/^sep(t|tember)?$/, 9],
  [/^oct(ober)?$/, 10],
  [/^nov(ember)?$/, 11],
  [/^dec(ember)?$/, 12],
];
const MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|march|mar|april|apr|may|june?|july?|aug(?:ust)?|sept(?:ember)?|sep|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

function monthNumber(word: string): number | null {
  return MONTHS.find(([re]) => re.test(word))?.[1] ?? null;
}

// ---------------------------------------------------------------- vocabulary

/** Words that carry no filter meaning. Anything else left over makes the parse "not confident". */
const STOPWORDS = new Set(
  `a an the i me my mine we our us you your of in on at for to from by with and or vs is are was were be been being do does did
  done have has had what whats which who how much many show list find give tell see get me all any some every each that this those these
  there their it its my money transactions transaction entries entry items item records record things stuff during within time
  please pls can could would should will shall about around overall altogether total totally so far till until up upto
  thing there's was were where when why spending spend spent spends expense expenses expenditure paid pay pays paying cost costs
  bought buy purchase purchases outgo outgoing income earned earn earning earnings received receive got credited credit inflow
  transfer transfers transferred moved sum count number avg average mean biggest largest highest top most expensive costliest big large
  per by breakdown wise split grouped group each category categories month months monthly account accounts did done made make
  than more less over under above below between least most only just also rupees rupee rs inr like go went ive i've
  festival festivals festive season
  pe par mein me main maine mera meri mere mujhe hamara humara humne hum apna apni apne ka ki ke ko ne hua hui hue huye huya
  kiya kiye kya tha thi the hai hain sab sabhi saare sare aur ya bhi tak ab abhi batao bata bataiye bataye dikhao dikha
  dikhaiye dikhaye diya diye di gaya gaye gayi gya liya liye lagaya lage laga lagi paisa paise rupaye rupaiye rupay rupya
  wala wale wali waale vale kaun konsa kaunsa kahan kab jo se kar karo kiye karna tyohar tyohaar tehwar
  में मैंने मैने मैं मेरा मेरी मेरे मुझे हमने का की के को ने पर पे से हुआ हुई हुए किया किए किये क्या है हैं था थी थे और या भी तक सब
  सारे अब दिखाओ बताओ बताइए दिखाइए दिया दिए गया गए गई लगा लगे पैसे पैसा रुपये रुपए रुपया वाला वाले वाली त्योहार`.split(/\s+/),
);

/**
 * Extra words for the built-in categories (src/domain/categories.ts), so "food"
 * finds "Food & Dining", "petrol" finds "Fuel" and romanised Hindi ("khana",
 * "kiraya", "dawai") works too. Devanagari words are translated to these
 * English ones first (see HINDI_PHRASES).
 */
const CATEGORY_SYNONYMS: Record<string, readonly string[]> = {
  cat_food: ['food', 'dining', 'restaurant', 'restaurants', 'eating', 'lunch', 'dinner', 'breakfast', 'meals', 'meal', 'khana', 'khaana', 'khane', 'khaane', 'nashta', 'chai'],
  cat_groceries: ['grocery', 'groceries', 'vegetables', 'kirana', 'sabzi', 'sabji', 'sabziyan', 'rashan', 'ration'],
  cat_transport: ['transport', 'commute', 'cab', 'cabs', 'taxi', 'auto', 'travelling', 'metro', 'bus'],
  cat_fuel: ['fuel', 'petrol', 'diesel'],
  cat_shopping: ['shopping', 'clothes', 'kapde', 'kapdon', 'kharidari'],
  cat_bills: ['bill', 'bills', 'utilities', 'utility', 'electricity', 'bijli', 'bijlee'],
  cat_rent: ['rent', 'kiraya', 'kiraaya', 'kiraye', 'kiraaye'],
  cat_health: ['health', 'medical', 'medicine', 'medicines', 'doctor', 'pharmacy', 'dawai', 'dawaai', 'davai', 'dawa', 'dava', 'dawaiyan', 'dawaiyon'],
  cat_entertainment: ['entertainment', 'movie', 'movies', 'fun'],
  cat_travel: ['travel', 'trip', 'trips', 'holiday', 'vacation', 'safar', 'yatra'],
  cat_education: ['education', 'school', 'tuition', 'courses', 'fees', 'padhai', 'padhaai'],
  cat_emi: ['emi', 'emis', 'loan', 'loans', 'karz', 'karza', 'karja'],
  cat_investments: ['investment', 'investments', 'investing', 'sip', 'sips', 'nivesh'],
  cat_salary: ['salary', 'paycheck', 'tankhwah', 'tankha', 'vetan', 'pagar'],
  cat_interest: ['interest', 'byaj', 'byaaj'],
  cat_refund: ['refund', 'refunds', 'cashback'],
};

const GENERIC_NAME_WORDS = new Set(['and', 'other', 'others', 'the', 'of', 'in', 'out', 'misc']);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------- amounts

const CURRENCY_PREFIX = '(?:₹|rs\\.?|inr|\\$|€|£)?\\s*';
const NUMBER = '(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|thousand|lakhs?|lacs?|l)?\\b';
/** An optional currency word after a number ("500 rupaye se zyada"). */
const RUPEE_SUFFIX = '(?:(?:rs\\.?|rupees?|rupaye|rupaiye|rupay|rupye|inr|₹)\\s*)?';

function toMinor(digits: string, unit: string | undefined): number | null {
  const value = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  const multiplier = !unit ? 1 : unit === 'k' || unit === 'thousand' ? 1_000 : 100_000;
  const minor = Math.round(value * multiplier * 100);
  return minor >= 0 && minor <= MAX_AMOUNT_MINOR ? minor : null;
}

// ---------------------------------------------------------------- Hindi and Hinglish

/**
 * Characters that make up a word: Latin, digits and Devanagari (U+0900–U+097F,
 * which includes the vowel signs). JavaScript's \b only knows ASCII, so
 * phrases are bounded with this class instead. Explicit ranges, not \p{L},
 * keep the regexes portable across JS engines.
 */
const WORD_CHARS = 'a-z0-9\\u00C0-\\u024F\\u0900-\\u097F';
const WORD_RE = new RegExp(`[a-z\\u00C0-\\u024F\\u0900-\\u097F][${WORD_CHARS}'&.-]*`, 'g');

/** Nukta forms → base letter, chandrabindu → anusvara, Devanagari digits → ASCII, danda → space. */
function normaliseDevanagari(text: string): string {
  return text
    .replace(/[क़-य़]/g, (c) => 'कखगजडढफय'[c.charCodeAt(0) - 0x0958])
    .replace(/ऩ/g, 'न')
    .replace(/ऱ/g, 'र')
    .replace(/ऴ/g, 'ळ')
    .replace(/[़‌‍]/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[।॥]/g, ' ');
}

function phraseRegex(alternatives: readonly string[]): RegExp {
  const body = alternatives
    .map((a) => normaliseDevanagari(a).trim().split(/\s+/).map(escapeRegExp).join('\\s+'))
    .sort((a, b) => b.length - a.length)
    .join('|');
  return new RegExp(`(?<![${WORD_CHARS}])(?:${body})(?![${WORD_CHARS}])`, 'g');
}

/**
 * Hindi (Devanagari) and romanised Hindi phrases rewritten into the English
 * the rest of the parser understands. Order matters: longer phrases first
 * ("pichle mahine" before "pichle" and "mahine").
 */
const HINDI_PHRASES: readonly (readonly [readonly string[], string])[] = [
  // dates
  [['परसों', 'परसो', 'parso', 'parson', 'parsoon', 'parsun'], 'day before yesterday'],
  [['आज', 'aaj', 'aj ke din'], 'today'],
  [['इस हफ्ते', 'इस हफ्ता', 'इस सप्ताह', 'इस वीक', 'is hafte', 'iss hafte', 'is hafta', 'iss hafta', 'is week'], 'this week'],
  [['पिछले हफ्ते', 'पिछला हफ्ता', 'पिछले सप्ताह', 'पिछले वीक', 'pichle hafte', 'pichhle hafte', 'pichla hafta', 'pichhla hafta', 'pichle week', 'pichhle week', 'last hafte'], 'last week'],
  [['इस महीने', 'इस माह', 'इस मंथ', 'is mahine', 'iss mahine', 'is mahina', 'is month'], 'this month'],
  [['पिछले महीने', 'पिछला महीना', 'पिछले माह', 'pichle mahine', 'pichhle mahine', 'pichla mahina', 'pichhla mahina', 'pichle month', 'pichhle month', 'last mahine'], 'last month'],
  [['इस साल', 'इस वर्ष', 'इस बरस', 'is saal', 'iss saal', 'is sal', 'iss sal', 'is varsh'], 'this year'],
  [['पिछले साल', 'पिछला साल', 'पिछले वर्ष', 'pichle saal', 'pichhle saal', 'pichla saal', 'pichhla saal', 'pichle sal', 'pichle year', 'last saal'], 'last year'],
  [['अगले साल', 'agle saal', 'agle sal'], 'next year'],
  [['नया साल', 'नए साल', 'नये साल', 'naya saal', 'naye saal', 'naye sal', 'nya saal'], 'new year'],
  [['हर महीने', 'हर महीना', 'har mahine', 'har mahina', 'mahine wise', 'mahina wise', 'month wise'], 'monthly'],
  [['हर कैटेगरी', 'हर श्रेणी', 'har category', 'category ke hisab se', 'category ke hisaab se', 'category wise'], 'by category'],
  [['हर अकाउंट', 'har account', 'account ke hisab se', 'account ke hisaab se'], 'by account'],
  [['पिछले', 'पिछला', 'पिछली', 'pichle', 'pichhle', 'pichla', 'pichli', 'pichhli'], 'last'],
  [['अगले', 'अगली', 'agle', 'agli'], 'next'],
  [['दिनों', 'दिन', 'dino', 'dinon', 'din'], 'days'],
  [['हफ्तों', 'हफ्ते', 'हफ्ता', 'सप्ताह', 'hafton', 'hafte', 'hafta', 'haftey'], 'week'],
  [['महीनों', 'महीने', 'महीना', 'mahino', 'mahinon', 'mahine', 'mahina'], 'month'],
  [['साल', 'वर्ष', 'saal'], 'year'],
  [['जनवरी'], 'january'], [['फरवरी'], 'february'], [['मार्च'], 'march'], [['अप्रैल'], 'april'], [['मई'], 'in may'], [['जून'], 'june'],
  [['जुलाई'], 'july'], [['अगस्त'], 'august'], [['सितंबर', 'सितम्बर'], 'september'], [['अक्टूबर', 'अक्तूबर'], 'october'],
  [['नवंबर', 'नवम्बर'], 'november'], [['दिसंबर', 'दिसम्बर'], 'december'],
  // what to compute
  [['कितनी बार', 'कितने बार', 'कितनी दफा', 'kitni baar', 'kitne baar', 'kitni bar', 'kitne bar', 'kitni dafa', 'kitni dafaa'], 'how many'],
  [['कितना', 'कितने', 'कितनी', 'kitna', 'kitne', 'kitni', 'kitnaa'], 'how much'],
  [
    ['सबसे बडा', 'सबसे बडी', 'सबसे बडे', 'सबसे ज्यादा', 'सबसे महंगा', 'सबसे महंगी', 'सबसे महंगे', 'sabse bada', 'sabse badi', 'sabse bade', 'sabse zyada', 'sabse jyada', 'sabse zyaada', 'sabse mehenga', 'sabse mehnga', 'sabse mehngi', 'sabse mehenge', 'sabse mehnge'],
    'biggest',
  ],
  [['औसत', 'ausat', 'ausatan'], 'average'],
  [['कुल', 'टोटल', 'kul'], 'total'],
  // kind
  [['खर्चा', 'खर्चे', 'खर्च', 'खर्चों', 'kharcha', 'kharche', 'kharch', 'kharchaa', 'kharchey', 'kharchon', 'kharach'], 'spent'],
  [['कमाई', 'आमदनी', 'आय', 'kamai', 'kamaai', 'kamaya', 'kamaayi', 'kamayi', 'aamdani', 'amdani', 'aamdni'], 'income'],
  // amounts
  [['से ज्यादा', 'से अधिक', 'से ऊपर', 'से उपर'], 'se zyada'],
  [['से कम', 'से नीचे'], 'se kam'],
  [['के बीच'], 'ke beech'],
  [['हजार', 'hazaar', 'hazar', 'hajar', 'hajaar'], 'thousand'],
  [['लाख'], 'lakh'],
  [['रुपये', 'रुपए', 'रुपया', 'रु'], 'rupees'],
  // festivals (names only; FESTIVAL_RE resolves them)
  [['दिवाली', 'दीवाली', 'दीपावली', 'deepavali', 'deepawali', 'dipawali', 'dipavali', 'diwaali', 'divali', 'diwali'], 'diwali'],
  [['होली', 'holi'], 'holi'],
  [['नवरात्रि', 'नवरात्र', 'नवरात्रे', 'नवरात्रों', 'navratri', 'navaratri', 'navratra', 'navratre', 'navratron', 'navratras'], 'navratri'],
  [['दशहरा', 'दशहरे', 'दसहरा', 'विजयादशमी', 'dussehra', 'dusshera', 'dussera', 'dasara', 'dashara', 'dasehra', 'dushera', 'vijayadashami', 'vijaya dashami'], 'dussehra'],
  [['रक्षाबंधन', 'रक्षा बंधन', 'राखी', 'raksha bandhan', 'rakshabandhan', 'raksha bandan', 'rakhi'], 'raksha bandhan'],
  [['गणेश चतुर्थी', 'गणपति', 'ganesh chaturthi', 'ganesh chathurthi', 'ganesha chaturthi', 'vinayaka chaturthi', 'vinayak chaturthi', 'ganpati', 'ganapati'], 'ganesh chaturthi'],
  [['ईद उल फितर', 'ईद-उल-फितर', 'ईद', 'eid ul fitr', 'eid-ul-fitr', 'eid al fitr', 'eid al-fitr', 'eid-al-fitr', 'eid ul-fitr', 'id ul fitr', 'ramzan eid', 'ramadan eid', 'meethi eid', 'mithi eid'], 'eid'],
  [['क्रिसमस', 'xmas', 'x-mas', 'christmas', 'chrismas', 'krismas'], 'christmas'],
  // categories (romanised ones are in CATEGORY_SYNONYMS)
  [['खाने पीने', 'खाने-पीने', 'खाना', 'खाने', 'भोजन', 'नाश्ता', 'नाश्ते', 'चाय'], 'food'],
  [['किराया', 'किराये', 'किराए'], 'rent'],
  [['दवाई', 'दवाइयों', 'दवाइयां', 'दवाएं', 'दवा', 'दवाओं'], 'medicine'],
  [['पेट्रोल'], 'petrol'],
  [['डीजल'], 'diesel'],
  [['सब्जी', 'सब्जियों', 'सब्जियां', 'राशन', 'किराना', 'ग्रोसरी'], 'groceries'],
  [['बिजली'], 'electricity'],
  [['बिल', 'बिलों'], 'bills'],
  [['यात्रा', 'सफर', 'ट्रिप'], 'travel'],
  [['पढाई', 'फीस'], 'education'],
  [['कपडे', 'कपडों', 'खरीदारी', 'शॉपिंग'], 'shopping'],
  [['निवेश'], 'investment'],
  [['वेतन', 'तनख्वाह', 'सैलरी', 'पगार'], 'salary'],
  [['ब्याज'], 'interest'],
  [['कर्ज', 'कर्जा', 'लोन', 'ईएमआई'], 'loan'],
  [['ऑटो', 'टैक्सी', 'मेट्रो', 'कैब'], 'transport'],
  [['मनोरंजन', 'फिल्म', 'मूवी'], 'movies'],
];

const HINDI_RULES: readonly (readonly [RegExp, string])[] = HINDI_PHRASES.map(([words, english]) => [phraseRegex(words), ` ${english} `]);

/** "kal" is yesterday when talking about money already spent; with these words it may be tomorrow. */
const FUTURE_WORDS = phraseRegex([
  'hoga', 'hogi', 'honge', 'hoge', 'karunga', 'karungi', 'karenge', 'dena hai', 'dene hai', 'bharna hai', 'aayega', 'aayegi', 'aane wala', 'aane wali',
  'tomorrow', 'upcoming', 'due', 'होगा', 'होगी', 'होंगे', 'करूंगा', 'करूंगी', 'करेंगे', 'देना है', 'भरना है', 'आएगा', 'आएगी', 'आने वाला', 'आने वाली',
]);
const KAL = phraseRegex(['kal', 'कल', 'kall']);

/** Words that suggest romanised Hindi, for the language hint sent to the AI. */
const HINGLISH_MARKERS = new Set(
  `kitna kitne kitni kharcha kharche kharch kamai pichle pichhle pichla mahine mahina hafte hafta saal aaj kal parso hua hui kiya mein
  zyada jyada sabse batao dikhao khana khane kiraya dawai wala wale mera meri mere maine liye diye gaye`.split(/\s+/),
);

/** The app's guess at a question's language, sent to the AI as a hint: Devanagari → "hi", romanised Hindi → "hinglish". */
export function detectQuestionLanguage(question: string): 'hi' | 'hinglish' | 'en' {
  if (/[ऀ-ॿ]/.test(question)) return 'hi';
  const words = question.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.some((w) => HINGLISH_MARKERS.has(w)) ? 'hinglish' : 'en';
}

/** Lower-cases, tidies punctuation and rewrites Hindi/Hinglish into the English vocabulary below. */
function translateQuestion(text: string): string {
  let out = normaliseDevanagari(text);
  if (!FUTURE_WORDS.test(out)) out = out.replace(KAL, ' yesterday ');
  FUTURE_WORDS.lastIndex = 0;
  for (const [re, english] of HINDI_RULES) out = out.replace(re, english);
  return out;
}

// ---------------------------------------------------------------- festivals

export type Festival =
  | 'diwali'
  | 'holi'
  | 'navratri'
  | 'dussehra'
  | 'raksha bandhan'
  | 'ganesh chaturthi'
  | 'eid'
  | 'christmas'
  | 'christmas eve'
  | 'new year'
  | "new year's eve";

/**
 * Festival dates as observed in India, 2024–2030. Hindu festivals from Drik
 * Panchang (New Delhi), cross-checked with Hindupad; Diwali is the Lakshmi
 * Puja day, Holi the colour day (Dhulandi), Navratri runs from Ghatasthapana
 * to Maha Navami. Eid al-Fitr for 2024–2026 is the date most of India
 * observed (officeholidays.com); 2027–2030 are the expected dates and depend
 * on the moon sighting, so they may move by a day.
 */
export const FESTIVAL_DATES: {
  readonly [K in 'diwali' | 'holi' | 'dussehra' | 'raksha bandhan' | 'ganesh chaturthi' | 'eid']: Readonly<Record<number, IsoDate>>;
} & { readonly navratri: Readonly<Record<number, readonly [IsoDate, IsoDate]>> } = {
  diwali: { 2024: '2024-11-01', 2025: '2025-10-20', 2026: '2026-11-08', 2027: '2027-10-29', 2028: '2028-10-17', 2029: '2029-11-05', 2030: '2030-10-26' },
  holi: { 2024: '2024-03-25', 2025: '2025-03-14', 2026: '2026-03-04', 2027: '2027-03-22', 2028: '2028-03-11', 2029: '2029-03-01', 2030: '2030-03-20' },
  dussehra: { 2024: '2024-10-12', 2025: '2025-10-02', 2026: '2026-10-20', 2027: '2027-10-09', 2028: '2028-09-27', 2029: '2029-10-16', 2030: '2030-10-06' },
  'raksha bandhan': { 2024: '2024-08-19', 2025: '2025-08-09', 2026: '2026-08-28', 2027: '2027-08-17', 2028: '2028-08-05', 2029: '2029-08-23', 2030: '2030-08-13' },
  'ganesh chaturthi': { 2024: '2024-09-07', 2025: '2025-08-27', 2026: '2026-09-14', 2027: '2027-09-04', 2028: '2028-08-23', 2029: '2029-09-11', 2030: '2030-09-01' },
  eid: { 2024: '2024-04-11', 2025: '2025-03-31', 2026: '2026-03-21', 2027: '2027-03-10', 2028: '2028-02-27', 2029: '2029-02-15', 2030: '2030-02-05' },
  navratri: {
    2024: ['2024-10-03', '2024-10-11'],
    2025: ['2025-09-22', '2025-10-01'],
    2026: ['2026-10-11', '2026-10-19'],
    2027: ['2027-09-30', '2027-10-08'],
    2028: ['2028-09-19', '2028-09-26'],
    2029: ['2029-10-08', '2029-10-15'],
    2030: ['2030-09-28', '2030-10-05'],
  },
};

/**
 * The date range a festival phrase means in a given year, or null when the
 * year is outside the table. Plain "Diwali" is the five festival days
 * (Dhanteras to Bhai Dooj, taken as 2 days either side of Lakshmi Puja),
 * "Holi" includes Holika Dahan the evening before, "Navratri" is its nine (or
 * so) nights, "New Year" is New Year's Eve and Day. "<festival> week" is the
 * 7 days centred on the festival day.
 */
export function festivalRange(festival: Festival, year: number, week = false): { from: IsoDate; to: IsoDate } | null {
  const around = (day: IsoDate, before: number, after: number) => ({ from: addDays(day, -before), to: addDays(day, after) });
  if (festival === 'navratri') {
    const range = FESTIVAL_DATES.navratri[year];
    return range ? { from: range[0], to: range[1] } : null;
  }
  if (festival === 'christmas') return around(`${year}-12-25`, week ? 3 : 0, week ? 3 : 0);
  if (festival === 'christmas eve') return around(`${year}-12-24`, 0, 0);
  if (festival === "new year's eve") return around(`${year}-12-31`, 0, 0);
  if (festival === 'new year') return week ? around(`${year}-01-01`, 3, 3) : around(`${year}-01-01`, 1, 0);
  const day = FESTIVAL_DATES[festival][year];
  if (!day) return null;
  if (week) return around(day, 3, 3);
  if (festival === 'diwali') return around(day, 2, 2);
  if (festival === 'holi') return around(day, 1, 0);
  return around(day, 0, 0);
}

const FESTIVAL_NAME = "diwali|holi|navratri|dussehra|raksha\\s+bandhan|ganesh\\s+chaturthi|eid|christmas\\s+eve|christmas|new\\s+year'?s?\\s+eve|nye|new\\s+year'?s?(?:\\s+day)?";
/**
 * [1] this/last/next, [2] "year" after it ("last year's Diwali"), [3] "week of",
 * [4] the festival, [5] "week" after it, [6] a year, [7] this/last/next year after it.
 */
const FESTIVAL_RE = new RegExp(
  `(?:\\b(this|last|previous|next)\\s+(?:(year'?s?)\\s+(?:(?:ki|ka|ke|wali|wala|wale)\\s+)?)?)?` +
    `(?:\\b(?:the\\s+)?(week)\\s+(?:of|around)\\s+)?` +
    `\\b(${FESTIVAL_NAME})\\b` +
    `(?:\\s+(?:(?:ke|ki|ka|wale|wala|waale|vale|wali|of)\\s+)?(week)\\b)?` +
    `(?:\\s+(?:of\\s+|in\\s+)?((?:19|20)\\d{2})\\b)?` +
    `(?:\\s+(this|last|previous|next)\\s+year\\b)?`,
);

function festivalKey(name: string): Festival {
  const n = name.replace(/\s+/g, ' ');
  if (n === 'nye' || /^new year'?s? eve$/.test(n)) return "new year's eve";
  if (n.startsWith('new year')) return 'new year';
  return n as Festival;
}

// ---------------------------------------------------------------- the parser

export interface LocalParse {
  filter: QueryFilter;
  /** True when every meaningful word was understood, so the AI is not needed. */
  confident: boolean;
  /** Words the parser could not place (only used for the confidence decision and tests). */
  unknownWords: string[];
}

/** Turns common phrasing into a filter, entirely on the device. */
export function parseLocalQuery(question: string, ctx: QueryContext): LocalParse {
  const filter: QueryFilter = { ...EMPTY_FILTER, categoryIds: [], accountIds: [] };
  let rest = ` ${question.toLowerCase().slice(0, MAX_QUESTION_LENGTH).replace(/[’‘]/g, "'").replace(/[“”]/g, '"')} `;
  let recognised = 0;

  // Quoted text is a literal note search, kept as typed (before any translation).
  const quoted = /"([^"]{1,60})"/.exec(rest);
  if (quoted) {
    filter.text = quoted[1].trim();
    rest = rest.slice(0, quoted.index) + ' '.repeat(quoted[0].length) + rest.slice(quoted.index + quoted[0].length);
    recognised++;
  }
  // Hindi and Hinglish become the English phrases the rules below know.
  rest = ` ${translateQuestion(rest)} `;

  /** Runs `re` on the remaining text; on a match calls `apply` and blanks the matched words out. */
  const take = (re: RegExp, apply: (m: RegExpExecArray) => boolean | void): boolean => {
    const m = re.exec(rest);
    if (!m) return false;
    if (apply(m) === false) return false;
    rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    recognised++;
    return true;
  };

  // ---- dates (before amounts, so "last 7 days" is not read as an amount)
  const today = ctx.today;
  const [ty, tm] = parts(today);
  const setRange = (from: IsoDate, to: IsoDate) => {
    filter.dateFrom = from;
    filter.dateTo = to;
  };

  // Only the first matching date phrase is used.
  const dateRules: (() => boolean)[] = [
    () =>
      take(FESTIVAL_RE, (m) => {
        const [match, qualifier, qualifierYear, weekBefore, name, weekAfter, explicitYear, qualifierAfter] = m;
        const festival = festivalKey(name);
        // "Eid al-Adha" (Bakrid) is a different festival that is not in the table.
        if (festival === 'eid' && /^[\s-]*(?:al|ul|ul-|al-)?[\s-]*(?:adha|azha|zuha)\b/.test(rest.slice(m.index + match.length))) return false;
        const week = Boolean(weekBefore || weekAfter);
        const fixed = { christmas: true, 'christmas eve': true, 'new year': true, "new year's eve": true } as Record<string, boolean>;
        const start = (year: number) => festivalRange(festival, year, week)?.from ?? null;
        let year: number | null = null;
        const yearWord = qualifierYear ? qualifier : qualifierAfter;
        if (explicitYear) year = Number(explicitYear);
        else if (yearWord === 'this') year = ty;
        else if (yearWord === 'last' || yearWord === 'previous') year = ty - 1;
        else if (yearWord === 'next') year = ty + 1;
        else if (qualifier === 'next') {
          const thisYear = start(ty);
          year = thisYear && thisYear > today ? ty : ty + 1;
        } else if (qualifier === 'this') year = ty;
        else {
          // The most recent occurrence that has started (or "last Diwali").
          const thisYear = start(ty);
          year = thisYear && thisYear <= today ? ty : ty - 1;
        }
        if (!fixed[festival] && (year < 2024 || year > 2030)) return false;
        const range = festivalRange(festival, year, week);
        if (!range) return false;
        setRange(range.from, range.to);
      }),
    () =>
      take(/\b(?:in the |over the |for the )?(?:last|past|previous)\s+(\d{1,3})\s+(day|week|month)s?\b/, (m) => {
        const n = Number(m[1]);
        if (n < 1) return false;
        const unit = m[2];
        const from = unit === 'day' ? addDays(today, -(n - 1)) : unit === 'week' ? addDays(today, -(7 * n - 1)) : shiftDate(today, -n, 1);
        setRange(from, today);
      }),
    () => take(/\btoday\b/, () => setRange(today, today)),
    () =>
      take(/\b(?:the\s+)?day before yesterday\b/, () => {
        const d = addDays(today, -2);
        setRange(d, d);
      }),
    () =>
      take(/\byesterday\b/, () => {
        const y = addDays(today, -1);
        setRange(y, y);
      }),
    () => take(/\b(?:this|current)\s+week\b/, () => setRange(startOfWeek(today), today)),
    () =>
      take(/\b(?:last|previous|past)\s+week\b/, () => {
        const start = addDays(startOfWeek(today), -7);
        setRange(start, addDays(start, 6));
      }),
    () => take(/\b(?:this|current)\s+month\b/, () => setRange(monthRange(today.slice(0, 7)).start, today)),
    () =>
      take(/\b(?:last|previous|past)\s+month\b/, () => {
        const prev = monthRange(addDays(`${ty}-${pad(tm)}-01`, -1).slice(0, 7));
        setRange(prev.start, prev.end);
      }),
    () => take(/\b(?:this|current)\s+year\b/, () => setRange(`${ty}-01-01`, today)),
    () => take(/\b(?:last|previous|past)\s+year\b/, () => setRange(`${ty - 1}-01-01`, `${ty - 1}-12-31`)),
    () =>
      take(new RegExp(`\\b(?:(in|during|for|of|since)\\s+)?${MONTH_WORD}(?:\\s+(\\d{4}))?\\b`), (m) => {
        const prep = m[1];
        const word = m[2];
        const year = m[3] ? Number(m[3]) : null;
        // "may" is usually a verb; only read it as a month with a preposition or a year.
        if (word === 'may' && !prep && !year) return false;
        const month = monthNumber(word);
        if (!month) return false;
        const y = year ?? (month <= tm ? ty : ty - 1);
        if (y < 1900 || y > 2200) return false;
        const r = monthRange(`${y}-${pad(month)}`);
        if (prep === 'since') setRange(r.start, today);
        else setRange(r.start, r.end);
      }),
    () =>
      take(/\b(?:in|during|for|of)\s+((?:19|20)\d{2})\b/, (m) => {
        const y = Number(m[1]);
        setRange(`${y}-01-01`, y === ty ? today : `${y}-12-31`);
      }),
  ];
  dateRules.some((rule) => rule());

  // ---- amounts
  // Hindi puts the comparison after the number: "500 se zyada" (more than 500), "1000 aur 5000 ke beech".
  take(new RegExp(`${CURRENCY_PREFIX}${NUMBER}\\s*${RUPEE_SUFFIX}(?:aur|se|to|-)\\s*${CURRENCY_PREFIX}${NUMBER}\\s*${RUPEE_SUFFIX}(?:ke\\s+)?(?:beech|bich|darmiyan)\\b`), (m) => {
    const a = toMinor(m[1], m[2]);
    const b = toMinor(m[3], m[4]);
    if (a === null || b === null) return false;
    filter.minMinor = Math.min(a, b);
    filter.maxMinor = Math.max(a, b);
  });
  take(new RegExp(`${CURRENCY_PREFIX}${NUMBER}\\s*${RUPEE_SUFFIX}se\\s+(?:zyada|jyada|zyaada|jyaada|zada|jada|adhik|upar|uppar|more|above|over)\\b`), (m) => {
    const v = toMinor(m[1], m[2]);
    if (v === null) return false;
    filter.minMinor = v;
  });
  take(new RegExp(`${CURRENCY_PREFIX}${NUMBER}\\s*${RUPEE_SUFFIX}se\\s+(?:kam|neeche|niche|less|below|under)\\b`), (m) => {
    const v = toMinor(m[1], m[2]);
    if (v === null) return false;
    filter.maxMinor = v;
  });
  take(new RegExp(`\\bbetween\\s+${CURRENCY_PREFIX}${NUMBER}\\s*(?:and|to|-)\\s*${CURRENCY_PREFIX}${NUMBER}`), (m) => {
    const a = toMinor(m[1], m[2]);
    const b = toMinor(m[3], m[4]);
    if (a === null || b === null) return false;
    filter.minMinor = Math.min(a, b);
    filter.maxMinor = Math.max(a, b);
  });
  take(new RegExp(`(?:\\bmore than|\\bgreater than|\\bbigger than|\\bover|\\babove|\\bat least|\\bexceeding|>=?)\\s*${CURRENCY_PREFIX}${NUMBER}`), (m) => {
    const v = toMinor(m[1], m[2]);
    if (v === null) return false;
    filter.minMinor = v;
  });
  take(new RegExp(`(?:\\bless than|\\bunder|\\bbelow|\\bat most|\\bcheaper than|\\bup ?to|<=?)\\s*${CURRENCY_PREFIX}${NUMBER}`), (m) => {
    const v = toMinor(m[1], m[2]);
    if (v === null) return false;
    filter.maxMinor = v;
  });

  // ---- what to compute
  const has = (re: RegExp) => re.test(rest);
  if (has(/\bhow many\b|\bnumber of\b|\bcount\b/)) filter.aggregate = 'count';
  else if (has(/\baverage\b|\bavg\b|\bmean\b/)) filter.aggregate = 'avg';
  else if (has(/\b(biggest|largest|highest|top|most expensive|costliest|big|large)\b/)) filter.aggregate = 'top';
  else if (has(/\bhow much\b|\btotal\b|\bsum\b|\boverall\b/)) filter.aggregate = 'sum';

  if (has(/\b(by|per|each|every)\s+(category|categories)\b|\bcategory[- ]?wise\b|\bbreakdown\b|\bsplit\b/)) filter.groupBy = 'category';
  else if (has(/\b(by|per|each|every)\s+months?\b|\bmonth[- ]?wise\b|\bmonthly\b|\bmonth by month\b/)) filter.groupBy = 'month';
  else if (has(/\b(by|per|each|every)\s+accounts?\b|\baccount[- ]?wise\b/)) filter.groupBy = 'account';
  if (filter.groupBy !== 'none' && filter.aggregate === 'list') filter.aggregate = 'sum';
  if (filter.aggregate !== 'list' || filter.groupBy !== 'none') recognised++;

  // ---- kind (transfer words are taken before categories, so "transfers" is not the "Transfers" category)
  if (has(/\btransfer(s|red)?\b|\bmoved\b/)) filter.kind = 'transfer';
  else if (has(/\b(income|earn(ed|ing|ings)?|received|receive|credited|inflow)\b/)) filter.kind = 'income';
  else if (has(/\b(spen[dt]|spending|spends|expenses?|expenditure|paid|pay|paying|cost|costs|bought|buy|purchases?|outgo(ing)?)\b/)) {
    filter.kind = 'expense';
  }
  if (filter.kind) recognised++;

  // ---- categories (full names first, then single words and synonyms)
  const categories = ctx.categories.filter((c) => filter.kind !== 'transfer' && (!filter.kind || c.kind === filter.kind));
  const pickCategory = (id: string) => {
    if (!filter.categoryIds.includes(id)) filter.categoryIds.push(id);
  };
  for (const c of [...categories].sort((a, b) => b.name.length - a.name.length)) {
    const name = c.name.toLowerCase().trim();
    if (name.length < 3 || GENERIC_NAME_WORDS.has(name)) continue;
    take(new RegExp(`(?<![\\w])${escapeRegExp(name)}(?![\\w])`), () => pickCategory(c.id));
  }
  const keywordOwners = new Map<string, string[]>();
  for (const c of categories) {
    const words = new Set([
      ...c.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !GENERIC_NAME_WORDS.has(w)),
      ...(CATEGORY_SYNONYMS[c.id] ?? []),
    ]);
    for (const w of words) {
      const key = stem(w);
      keywordOwners.set(key, [...(keywordOwners.get(key) ?? []), c.id]);
    }
  }
  rest = rest.replace(/[a-z0-9]+/g, (word) => {
    const owners = keywordOwners.get(stem(word));
    if (!owners || STOPWORDS.has(word)) return word;
    owners.forEach(pickCategory);
    recognised++;
    return ' '.repeat(word.length);
  });

  // ---- accounts
  for (const a of [...ctx.accounts].sort((x, y) => y.name.length - x.name.length)) {
    const name = a.name.toLowerCase().trim();
    if (name.length < 2) continue;
    take(new RegExp(`(?<![\\w])${escapeRegExp(name)}(?![\\w])(?:\\s+(?:account|card|bank|wallet))?`), () => {
      if (!filter.accountIds.includes(a.id)) filter.accountIds.push(a.id);
    });
  }

  // ---- merchant / note text: "at swiggy", "on uber", "from amazon"
  if (!filter.text) {
    for (const m of rest.matchAll(/\b(?:at|on|from|with|to|for)\s+([a-z0-9][a-z0-9&'.-]{2,40})\b/g)) {
      const word = m[1];
      if (STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
      filter.text = word;
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
      recognised++;
      break;
    }
  }
  // Hindi postpositions come after the name: "swiggy pe", "amazon se", "zomato par".
  if (!filter.text) {
    for (const m of rest.matchAll(/\b([a-z0-9][a-z0-9&'.-]{2,40})\s+(?:pe|par|se|mein|me)\b/g)) {
      const word = m[1];
      if (STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
      filter.text = word;
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
      recognised++;
      break;
    }
  }

  const unknownWords = (rest.match(WORD_RE) ?? []).filter((w) => !STOPWORDS.has(w) && w.length > 1);
  const normalized = normalizeFilter(filter, ctx);
  return { filter: normalized, confident: recognised > 0 && unknownWords.length === 0, unknownWords };
}

/** `months` months before `iso`, plus `plusDays`. */
function shiftDate(iso: IsoDate, months: number, plusDays: number): IsoDate {
  const [y, m, d] = parts(iso);
  const date = new Date(y, m - 1 + months, d + plusDays);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------------------------------------------------------------- validation

/**
 * Fills sensible defaults: totals and rankings are about spending unless the
 * chosen categories are all income; dates are put in order.
 */
export function normalizeFilter(filter: QueryFilter, ctx: Pick<QueryContext, 'categories'>): QueryFilter {
  const next = { ...filter, categoryIds: [...filter.categoryIds], accountIds: [...filter.accountIds] };
  if (next.dateFrom && next.dateTo && next.dateFrom > next.dateTo) [next.dateFrom, next.dateTo] = [next.dateTo, next.dateFrom];
  if (next.minMinor !== null && next.maxMinor !== null && next.minMinor > next.maxMinor) {
    [next.minMinor, next.maxMinor] = [next.maxMinor, next.minMinor];
  }
  if (!next.kind && next.categoryIds.length > 0) {
    const kinds = new Set(next.categoryIds.map((id) => ctx.categories.find((c) => c.id === id)?.kind).filter(Boolean));
    if (kinds.size === 1) next.kind = [...kinds][0] as CategoryKind;
  }
  if (!next.kind && (next.aggregate === 'sum' || next.aggregate === 'avg' || next.aggregate === 'top' || next.groupBy === 'category')) {
    next.kind = 'expense';
  }
  if (next.kind === 'transfer') next.categoryIds = [];
  if (next.groupBy === 'category' && next.kind === 'transfer') next.groupBy = 'none';
  return next;
}

/**
 * Validates a filter from outside the device (the AI). Unknown category and
 * account ids are dropped, amounts must be whole non-negative minor units,
 * and enums fall back to safe defaults. Returns null if it is not an object.
 */
export function sanitizeFilter(raw: unknown, ctx: QueryContext): QueryFilter | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const categoryIds = new Set(ctx.categories.map((c) => c.id));
  const accountIds = new Set(ctx.accounts.map((a) => a.id));
  const ids = (value: unknown, known: Set<string>) =>
    Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && known.has(v)))] : [];
  const amount = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT_MINOR ? value : null;
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, MAX_FILTER_TEXT) : '';

  return normalizeFilter(
    {
      kind: r.kind === 'expense' || r.kind === 'income' || r.kind === 'transfer' ? r.kind : null,
      categoryIds: ids(r.categoryIds, categoryIds),
      accountIds: ids(r.accountIds, accountIds),
      dateFrom: isIsoDate(r.dateFrom) ? r.dateFrom : null,
      dateTo: isIsoDate(r.dateTo) ? r.dateTo : null,
      text: text === '' ? null : text,
      minMinor: amount(r.minMinor),
      maxMinor: amount(r.maxMinor),
      aggregate: QUERY_AGGREGATES.includes(r.aggregate as QueryAggregate) ? (r.aggregate as QueryAggregate) : 'list',
      groupBy: QUERY_GROUP_BYS.includes(r.groupBy as QueryGroupBy) ? (r.groupBy as QueryGroupBy) : 'none',
    },
    ctx,
  );
}

/** True when the filter narrows nothing at all (so there is nothing useful to show). */
export function isEmptyFilter(filter: QueryFilter): boolean {
  return (
    !filter.kind &&
    filter.categoryIds.length === 0 &&
    filter.accountIds.length === 0 &&
    !filter.dateFrom &&
    !filter.dateTo &&
    !filter.text &&
    filter.minMinor === null &&
    filter.maxMinor === null &&
    filter.aggregate === 'list' &&
    filter.groupBy === 'none'
  );
}

// ---------------------------------------------------------------- description

/** "28 Nov 2026", "1–7 Nov 2026", "28 Oct – 3 Nov 2026", "Nov 2026". */
export function formatDateRange(from: IsoDate | null, to: IsoDate | null): string | null {
  if (!from && !to) return null;
  const label = (iso: IsoDate, withYear: boolean) => {
    const [y, m, d] = parts(iso);
    return `${d} ${MONTH_NAMES[m - 1]}${withYear ? ` ${y}` : ''}`;
  };
  if (from && !to) return `Since ${label(from, true)}`;
  if (!from && to) return `Until ${label(to, true)}`;
  const [fy, fm, fd] = parts(from!);
  const [ty, tm, td] = parts(to!);
  if (from === to) return label(from!, true);
  const lastDay = new Date(ty, tm, 0).getDate();
  if (fy === ty && fm === tm && fd === 1 && td === lastDay) return `${MONTH_NAMES[fm - 1]} ${fy}`;
  if (fy === ty && fm === 1 && fd === 1 && tm === 12 && td === 31) return String(fy);
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTH_NAMES[fm - 1]} ${fy}`;
  if (fy === ty) return `${label(from!, false)} – ${label(to!, true)}`;
  return `${label(from!, true)} – ${label(to!, true)}`;
}

/** Short labels for what the filter applies, shown as "Understood as" chips. */
export function describeFilter(
  filter: QueryFilter,
  names: { category: (id: string) => string | undefined; account: (id: string) => string | undefined; money: (minor: number) => string },
): string[] {
  const out: string[] = [];
  const kindLabel = { expense: 'Expenses', income: 'Income', transfer: 'Transfers' } as const;
  if (filter.kind) out.push(kindLabel[filter.kind]);
  for (const id of filter.categoryIds) {
    const name = names.category(id);
    if (name) out.push(name);
  }
  for (const id of filter.accountIds) {
    const name = names.account(id);
    if (name) out.push(name);
  }
  const range = formatDateRange(filter.dateFrom, filter.dateTo);
  if (range) out.push(range);
  if (filter.text) out.push(`“${filter.text}”`);
  if (filter.minMinor !== null && filter.maxMinor !== null) out.push(`${names.money(filter.minMinor)} – ${names.money(filter.maxMinor)}`);
  else if (filter.minMinor !== null) out.push(`Over ${names.money(filter.minMinor)}`);
  else if (filter.maxMinor !== null) out.push(`Under ${names.money(filter.maxMinor)}`);
  const groupLabel = { none: null, category: 'By category', month: 'By month', account: 'By account' } as const;
  if (groupLabel[filter.groupBy]) out.push(groupLabel[filter.groupBy]!);
  return out;
}
