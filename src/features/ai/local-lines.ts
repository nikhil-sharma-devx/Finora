/**
 * Ready-made lines for the roast, meme and payday-tip features. These work offline and signed out, and are
 * the fallback whenever Gemini is not available. `{n}` and `{place}` are filled from the facts.
 */
export type FlavourKind = 'roast' | 'meme' | 'payday-tip';
export type FlavourLanguage = 'en' | 'hi' | 'hinglish';

type Pool = Record<FlavourLanguage, readonly string[]>;

const ROAST_FOOD: Pool = {
  en: ['That is order number {n} this week. The delivery partner knows your door by heart.', '{n} food orders this week. Your kitchen is filing for a missing-person report.'],
  hinglish: ['Bhai, is hafte ka {n}va delivery order. Delivery wale bhaiya ab tumhe naam se jaante hain.', '{n} baar order kiya is hafte. Kitchen ne missing report likhwa di hai.'],
  hi: ['भाई, इस हफ्ते का {n}वाँ डिलीवरी ऑर्डर। डिलीवरी वाले भैया अब नाम से जानते हैं।', 'इस हफ्ते {n} बार ऑर्डर। रसोई ने गुमशुदगी की रिपोर्ट लिखवा दी है।'],
};

const ROAST_GENERIC: Pool = {
  en: ['Your wallet just sighed. Loudly.', 'Plot twist: the month still has {n} days left.', 'Future you called. They want their money back.'],
  hinglish: ['Yaar yeh toh overkill ho gaya.', 'Plot twist: mahina abhi {n} din baaki hai.', 'Future tum ne call kiya tha. Paisa wapas maang rahe hain.'],
  hi: ['यार यह तो ओवरकिल हो गया।', 'ट्विस्ट: महीने के अभी {n} दिन बाकी हैं।', 'भविष्य वाले तुमने फोन किया था। पैसे वापस माँग रहे हैं।'],
};

const MEMES: Pool = {
  en: [
    'Salary day: rich for 4 hours. Rent day: rich for 0 hours.',
    'My savings plan is simple: spend first, panic later.',
    'Budget is just a polite suggestion I ignore every weekend.',
    'Adulting is checking your balance and then checking it again hoping it changed.',
    'I do not have a spending problem. I have an earning-too-little problem.',
    'The 1st of the month and the 30th are two completely different people.',
  ],
  hinglish: [
    'Salary aate hi lagta hai ameer ho gaye. Rent aate hi pata chalta hai bhram tha.',
    'Meri saving ka plan simple hai: pehle kharch, phir ghabrana.',
    'Budget ek suggestion hai jo main har weekend ignore karta hoon.',
    'Balance check karna, phir dobara check karna ki shayad badal gaya ho. Yahi adulting hai.',
    '1 tareekh aur 30 tareekh ka banda alag hota hai.',
    'Paisa ped pe nahi ugta, par EMI mahine ki 5 ko zaroor ugti hai.',
  ],
  hi: [
    'सैलरी आते ही लगता है अमीर हो गए। किराया आते ही पता चलता है भ्रम था।',
    'मेरी बचत का प्लान सीधा है: पहले खर्च, फिर घबराना।',
    'बजट एक सुझाव है जिसे मैं हर वीकेंड नज़रअंदाज़ करता हूँ।',
    '1 तारीख और 30 तारीख का इंसान अलग होता है।',
  ],
};

const PAYDAY_TIPS: Pool = {
  en: ['Pay rent and EMIs first, then move your SIP, and only then spend. Pay yourself before the world.', 'Move your savings the same day the salary lands. Money you can see gets spent.', 'Set the month budget now while you feel generous toward future you.'],
  hinglish: ['Pehle rent aur EMI, phir SIP, uske baad hi kharch. Duniya se pehle khud ko pay karo.', 'Salary aate hi saving alag kar do. Jo paisa dikhta hai, wahi kharch hota hai.', 'Budget abhi set karo, jab future tum ke liye dil bada hai.'],
  hi: ['पहले किराया और EMI, फिर SIP, उसके बाद ही खर्च। दुनिया से पहले खुद को भुगतान करो।', 'सैलरी आते ही बचत अलग कर दो। जो पैसा दिखता है, वही खर्च होता है।'],
};

const POOLS: Record<FlavourKind, Pool> = { roast: ROAST_GENERIC, meme: MEMES, 'payday-tip': PAYDAY_TIPS };

export type FlavourFacts = Record<string, string | number | boolean>;

function fill(line: string, facts: FlavourFacts): string {
  return line.replace(/\{(\w+)\}/g, (_m, key: string) => (key in facts ? String(facts[key]) : ''));
}

/** A line for the request, picked with `pick` (a number in [0, 1), `Math.random` by default) so tests can be deterministic. */
export function localLine(kind: FlavourKind, language: FlavourLanguage, facts: FlavourFacts = {}, pick: () => number = Math.random): string {
  const pool =
    kind === 'roast' && typeof facts.foodOrders === 'number' && facts.foodOrders >= 3
      ? ROAST_FOOD[language].map((l) => fill(l, { n: facts.foodOrders as number }))
      : POOLS[kind][language].map((l) => fill(l, { n: typeof facts.daysLeft === 'number' ? facts.daysLeft : 10, ...facts }));
  return pool[Math.min(pool.length - 1, Math.floor(pick() * pool.length))];
}
