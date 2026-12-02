import {
  buildDigestText,
  formatAsOf,
  formatDigestTime,
  nextDigestDate,
  parseDigestTime,
  planDigest,
  serializeDigestTime,
  type DigestFigures,
} from '../digest-text';

const figures = (over: Partial<DigestFigures> = {}): DigestFigures => ({
  spentTodayMinor: 124000,
  expenseCountToday: 3,
  spentThisMonthMinor: 1200000,
  monthlyBudgetMinor: 2000000,
  ...over,
});

describe('daily digest text', () => {
  it('shows today’s spending and what is left in the budget', () => {
    expect(buildDigestText(figures(), 'INR', false)).toEqual({
      title: 'Today’s spending',
      body: 'You spent ₹1,240.00 today · ₹8,000.00 left in your monthly budget.',
    });
  });

  it('says how far over budget the month is', () => {
    expect(buildDigestText(figures({ spentThisMonthMinor: 2200000 }), 'INR', false).body).toBe(
      'You spent ₹1,240.00 today · ₹2,000.00 over your monthly budget.',
    );
    expect(buildDigestText(figures({ spentThisMonthMinor: 2000000 }), 'INR', false).body).toBe(
      'You spent ₹1,240.00 today · you’ve used all of your monthly budget.',
    );
  });

  it('falls back to the month’s spending without a budget', () => {
    expect(buildDigestText(figures({ monthlyBudgetMinor: null }), 'USD', false).body).toBe(
      'You spent $1,240.00 today · $12,000.00 spent so far this month.',
    );
  });

  it('nudges when nothing was spent', () => {
    const text = buildDigestText(figures({ spentTodayMinor: 0, expenseCountToday: 0 }), 'INR', false);
    expect(text.title).toBe('No spending today');
    expect(text.body).toContain('₹8,000.00 left in your monthly budget');
  });

  it('leaves every amount out in privacy mode', () => {
    expect(buildDigestText(figures(), 'INR', true)).toEqual({
      title: 'Your daily check-in',
      body: 'You logged 3 expenses today. Open Finora to see the details.',
    });
    expect(buildDigestText(figures({ expenseCountToday: 1 }), 'INR', true).body).toBe('You logged 1 expense today. Open Finora to see the details.');
    for (const f of [figures(), figures({ spentTodayMinor: 0, expenseCountToday: 0 }), figures({ spentThisMonthMinor: 9999999 })]) {
      const { title, body } = buildDigestText(f, 'INR', true);
      expect(`${title} ${body}`).not.toMatch(/₹|\.\d\d/);
    }
  });

  it('stays general when planned for a later day', () => {
    for (const hidden of [false, true]) {
      const text = buildDigestText(null, 'INR', hidden);
      expect(text.title).toBe('Your day in Finora');
      expect(text.body).not.toMatch(/₹|\d/);
    }
  });
});

describe('daily digest text read earlier the same day', () => {
  const asOf = new Date(2026, 10, 27, 18, 40);

  it('says "so far" with the time the figures were read, so it stays true if more is spent', () => {
    expect(buildDigestText(figures(), 'INR', false, asOf)).toEqual({
      title: 'Today so far',
      body: '₹1,240.00 spent so far today (as of 6:40 pm) · ₹8,000.00 left in your monthly budget.',
    });
    expect(buildDigestText(figures({ monthlyBudgetMinor: null }), 'INR', false, asOf).body).toBe(
      '₹1,240.00 spent so far today (as of 6:40 pm) · ₹12,000.00 spent so far this month.',
    );
  });

  it('never claims nothing was spent today, only that nothing is logged yet', () => {
    const text = buildDigestText(figures({ spentTodayMinor: 0, expenseCountToday: 0 }), 'INR', false, asOf);
    expect(text.title).toBe('No spending logged yet today');
    expect(text.body).toBe('Nothing logged so far today (as of 6:40 pm) · ₹8,000.00 left in your monthly budget. Anything to add before the day ends?');
  });

  it('keeps amounts out in privacy mode', () => {
    expect(buildDigestText(figures(), 'INR', true, asOf)).toEqual({
      title: 'Your daily check-in',
      body: '3 expenses logged so far today (as of 6:40 pm). Open Finora to see the details.',
    });
    expect(buildDigestText(figures({ expenseCountToday: 1 }), 'INR', true, asOf).body).toBe('1 expense logged so far today (as of 6:40 pm). Open Finora to see the details.');
    expect(buildDigestText(figures({ spentTodayMinor: 0, expenseCountToday: 0 }), 'INR', true, asOf).body).toBe(
      'Nothing logged so far today (as of 6:40 pm). Anything to add before the day ends?',
    );
    for (const f of [figures(), figures({ spentTodayMinor: 0, expenseCountToday: 0 })]) {
      const { title, body } = buildDigestText(f, 'INR', true, asOf);
      expect(`${title} ${body}`).not.toMatch(/₹|\.\d\d/);
    }
  });

  it('formats the as-of time in 12-hour style', () => {
    expect(formatAsOf(new Date(2026, 10, 27, 0, 5))).toBe('12:05 am');
    expect(formatAsOf(new Date(2026, 10, 27, 12, 0))).toBe('12:00 pm');
  });
});

describe('planDigest', () => {
  const time = { hour: 21, minute: 0 };

  it('carries today’s figures only when it fires the same day', () => {
    expect(planDigest(new Date(2026, 10, 27, 18, 40), time)).toEqual({ fireAt: new Date(2026, 10, 27, 21, 0), sameDay: true });
    expect(planDigest(new Date(2026, 10, 27, 21, 0), time)).toEqual({ fireAt: new Date(2026, 10, 28, 21, 0), sameDay: false });
    expect(planDigest(new Date(2026, 10, 27, 23, 30), time).sameDay).toBe(false);
  });

  it('handles a digest time just after midnight and month ends', () => {
    const early = { hour: 0, minute: 30 };
    expect(planDigest(new Date(2026, 10, 30, 0, 10), early)).toEqual({ fireAt: new Date(2026, 10, 30, 0, 30), sameDay: true });
    expect(planDigest(new Date(2026, 10, 30, 22, 0), early)).toEqual({ fireAt: new Date(2026, 11, 1, 0, 30), sameDay: false });
  });
});

describe('digest time', () => {
  it('parses and formats times, defaulting to 9 pm', () => {
    expect(parseDigestTime('07:30')).toEqual({ hour: 7, minute: 30 });
    expect(parseDigestTime(null)).toEqual({ hour: 21, minute: 0 });
    expect(parseDigestTime('25:00')).toEqual({ hour: 21, minute: 0 });
    expect(parseDigestTime('nonsense')).toEqual({ hour: 21, minute: 0 });
    expect(serializeDigestTime({ hour: 7, minute: 5 })).toBe('07:05');
    expect(formatDigestTime({ hour: 21, minute: 0 })).toBe('9:00 pm');
    expect(formatDigestTime({ hour: 0, minute: 15 })).toBe('12:15 am');
    expect(formatDigestTime({ hour: 12, minute: 0 })).toBe('12:00 pm');
  });

  it('fires later today when the time is ahead, otherwise tomorrow', () => {
    const at = (h: number, m: number) => new Date(2026, 10, 27, h, m);
    expect(nextDigestDate(at(14, 0), { hour: 21, minute: 0 })).toEqual(at(21, 0));
    expect(nextDigestDate(at(21, 0), { hour: 21, minute: 0 })).toEqual(new Date(2026, 10, 28, 21, 0));
    expect(nextDigestDate(new Date(2026, 10, 30, 22, 0), { hour: 21, minute: 0 })).toEqual(new Date(2026, 11, 1, 21, 0));
  });
});
