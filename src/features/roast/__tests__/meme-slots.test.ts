import { planMemeSlots } from '../meme-slots';

const quiet = { enabled: true, startMin: 22 * 60, endMin: 8 * 60 };
const NOW = new Date(2026, 11, 2, 7, 0); // 7 am, inside quiet hours

describe('planMemeSlots', () => {
  it('plans exactly perDay memes on each full day', () => {
    for (const perDay of [1, 2, 3, 5]) {
      const slots = planMemeSlots(NOW, quiet, perDay, 3);
      const nextDay = slots.filter((s) => s.getDate() === 3);
      expect(nextDay).toHaveLength(perDay);
    }
  });

  it('never lands inside quiet hours, whatever the random numbers are', () => {
    for (const r of [0, 0.25, 0.5, 0.99999]) {
      for (const s of planMemeSlots(NOW, quiet, 5, 7, () => r)) {
        const m = s.getHours() * 60 + s.getMinutes();
        expect(m >= 8 * 60 && m < 22 * 60).toBe(true);
      }
    }
  });

  it('spreads a day out instead of clustering', () => {
    const times = planMemeSlots(NOW, quiet, 3, 2).filter((s) => s.getDate() === 3).map((s) => s.getTime());
    expect(new Set(times).size).toBe(3);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('uses the whole day when quiet hours are off and skips moments already past', () => {
    const off = { enabled: false, startMin: 0, endMin: 0 };
    const slots = planMemeSlots(new Date(2026, 11, 2, 23, 50), off, 5, 1);
    expect(slots.every((s) => s.getTime() > new Date(2026, 11, 2, 23, 52).getTime())).toBe(true);
  });
});
