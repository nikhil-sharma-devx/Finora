import { MASKED_AMOUNT } from '@/features/privacy/privacy';

import { buildWidgetContent, currencyOrDefault, formatWidgetAmount, isTallWidget, widgetColors } from '../widget-format';

describe('widget amounts', () => {
  it('shows whole units without decimals', () => {
    expect(formatWidgetAmount(124000, 'INR', false)).toBe('₹1,240');
    expect(formatWidgetAmount(12345600, 'INR', false)).toBe('₹1,23,456');
    expect(formatWidgetAmount(0, 'USD', false)).toBe('$0');
  });

  it('rounds to the nearest whole unit', () => {
    expect(formatWidgetAmount(124050, 'INR', false)).toBe('₹1,241');
    expect(formatWidgetAmount(124049, 'INR', false)).toBe('₹1,240');
  });

  it('masks amounts in privacy mode', () => {
    expect(formatWidgetAmount(124000, 'INR', true)).toBe(MASKED_AMOUNT);
  });
});

describe('widget content', () => {
  const figures = { spentTodayMinor: 124000, spentThisMonthMinor: 1200000 };

  it('formats both figures', () => {
    const content = buildWidgetContent(figures, 'INR', false);
    expect(content.today).toBe('₹1,240');
    expect(content.month).toBe('₹12,000');
    expect(content.accessibilityLabel).toContain('₹1,240');
  });

  it('keeps amounts out of the accessibility label when hidden', () => {
    const content = buildWidgetContent(figures, 'INR', true);
    expect(content.today).toBe(MASKED_AMOUNT);
    expect(content.month).toBe(MASKED_AMOUNT);
    expect(content.accessibilityLabel).not.toMatch(/\d/);
  });

  it('shows placeholders when the data could not be read', () => {
    const content = buildWidgetContent(null, 'INR', false);
    expect(content.today).toBe('—');
    expect(content.month).toBe('—');
  });
});

describe('widget helpers', () => {
  it('falls back to INR for a missing or unknown currency', () => {
    expect(currencyOrDefault(null)).toBe('INR');
    expect(currencyOrDefault('XYZ')).toBe('INR');
    expect(currencyOrDefault('USD')).toBe('USD');
  });

  it('picks the layout from the height', () => {
    expect(isTallWidget(80)).toBe(false);
    expect(isTallWidget(140)).toBe(true);
  });

  it('uses the app palette for each scheme', () => {
    expect(widgetColors('light').primary).toBe('#0F766E');
    expect(widgetColors('dark').primary).toBe('#2DD4BF');
  });
});
