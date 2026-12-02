import { detectRecurring, knownServiceFor, parseDecisions, summariseSubscriptions, type ExpenseLike } from '../detect';

let n = 0;
const tx = (note: string, amountMinor: number, occurredOn: string): ExpenseLike => ({ id: `t${n++}`, note, amountMinor, occurredOn });
const TODAY = '2026-12-01';

describe('detectRecurring', () => {
  it('finds a merchant paid about monthly for about the same amount', () => {
    const found = detectRecurring(
      [tx('Netflix', 64900, '2026-09-05'), tx('Netflix', 64900, '2026-10-05'), tx('Netflix', 64900, '2026-11-05'), tx('Chai', 2000, '2026-11-06')],
      TODAY,
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ key: 'netflix', known: 'Netflix', count: 3, typicalMinor: 64900, monthlyMinor: 64900, annualMinor: 64900 * 12, active: true });
  });

  it('needs three payments for an unknown merchant but two for a known service', () => {
    expect(detectRecurring([tx('Rohit Sharma', 500000, '2026-10-01'), tx('Rohit Sharma', 500000, '2026-11-01')], TODAY)).toHaveLength(0);
    expect(detectRecurring([tx('Spotify', 11900, '2026-10-03'), tx('Spotify', 11900, '2026-11-03')], TODAY)).toHaveLength(1);
  });

  it('ignores payments that are not monthly', () => {
    const weekly = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'].map((d) => tx('Dominos', 40000, d));
    expect(detectRecurring(weekly, TODAY)).toHaveLength(0);
  });

  it('ignores amounts that keep changing', () => {
    const varying = [tx('Swiggy', 20000, '2026-09-02'), tx('Swiggy', 90000, '2026-10-02'), tx('Swiggy', 45000, '2026-11-02')];
    expect(detectRecurring(varying, TODAY)).toHaveLength(0);
  });

  it('allows small changes in amount (a price rise within 10%)', () => {
    const found = detectRecurring([tx('Hotstar', 29900, '2026-09-10'), tx('Hotstar', 29900, '2026-10-10'), tx('Hotstar', 32000, '2026-11-10')], TODAY);
    expect(found).toHaveLength(1);
  });

  it('marks a payment that stopped long ago as no longer active, and lists active ones first', () => {
    const found = detectRecurring(
      [
        tx('Gym membership', 150000, '2026-03-01'),
        tx('Gym membership', 150000, '2026-04-01'),
        tx('Gym membership', 150000, '2026-05-01'),
        tx('Jio', 29900, '2026-09-20'),
        tx('Jio', 29900, '2026-10-20'),
        tx('Jio', 29900, '2026-11-20'),
      ],
      TODAY,
    );
    expect(found.map((f) => [f.key, f.active])).toEqual([
      ['jio', true],
      ['gym', false],
    ]);
  });

  it('ignores notes with no merchant and zero amounts', () => {
    expect(detectRecurring([tx('', 100, '2026-09-01'), tx('', 100, '2026-10-01'), tx('', 100, '2026-11-01')], TODAY)).toEqual([]);
  });
});

describe('knownServiceFor', () => {
  it('matches words in the note', () => {
    expect(knownServiceFor('UPI/ChatGPT subscription')).toBe('ChatGPT');
    expect(knownServiceFor('Amazon Prime annual')).toBe('Amazon Prime');
    expect(knownServiceFor('Groceries')).toBeNull();
  });
});

describe('decisions', () => {
  it('parses saved decisions and drops junk', () => {
    expect(parseDecisions('{"netflix":"subscription","rent":"one-off","x":"maybe"}')).toEqual({ netflix: 'subscription', rent: 'one-off' });
    expect(parseDecisions('bad')).toEqual({});
    expect(parseDecisions(null)).toEqual({});
  });

  it('totals the confirmed subscriptions and lists the rest to review', () => {
    const detected = detectRecurring(
      [
        ...['2026-09-05', '2026-10-05', '2026-11-05'].map((d) => tx('Netflix', 64900, d)),
        ...['2026-09-09', '2026-10-09', '2026-11-09'].map((d) => tx('Spotify', 11900, d)),
        ...['2026-09-12', '2026-10-12', '2026-11-12'].map((d) => tx('Rohit Sharma', 500000, d)),
      ],
      TODAY,
    );
    const totals = summariseSubscriptions(detected, { netflix: 'subscription', rohit: 'one-off' });
    expect(totals.confirmedCount).toBe(1);
    expect(totals.confirmedMonthlyMinor).toBe(64900);
    expect(totals.confirmedAnnualMinor).toBe(64900 * 12);
    expect(totals.toReview.map((d) => d.key)).toEqual(['spotify']);
  });
});
