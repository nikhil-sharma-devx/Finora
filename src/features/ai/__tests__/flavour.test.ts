import { getFlavour, getFlavourLines, parseFlavourResponse, sendableFacts } from '../flavour';
import { localLine } from '../local-lines';

jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock('@/features/ask/assistant-client', () => ({ invokeAssistant: jest.fn() }));
describe('local lines', () => {
  it('fills the facts into a line and picks deterministically', () => {
    expect(localLine('roast', 'en', { foodOrders: 4 }, () => 0)).toContain('4');
    expect(localLine('roast', 'hinglish', { foodOrders: 5 }, () => 0)).toContain('5');
    expect(localLine('meme', 'hi', {}, () => 0.999)).toMatch(/[ऀ-ॿ]/);
  });

  it('uses the generic roast pool when there is no delivery streak', () => {
    const line = localLine('roast', 'en', { daysLeft: 12 }, () => 0.5);
    expect(line.length).toBeGreaterThan(0);
    expect(line).not.toContain('{');
  });
});

describe('flavour', () => {
  it('only lets numbers and booleans leave the phone', () => {
    expect(sendableFacts({ foodOrders: 4, flag: true, merchant: 'Swiggy', nan: NaN })).toEqual({ foodOrders: 4, flag: true });
  });

  it('parses the server response and rejects other shapes', () => {
    expect(parseFlavourResponse({ lines: [' a ', '', 3, 'b'] })).toEqual(['a', 'b']);
    expect(parseFlavourResponse({ lines: [] })).toBeNull();
    expect(parseFlavourResponse(null)).toBeNull();
    expect(parseFlavourResponse({})).toBeNull();
  });

  it('falls back to ready-made lines when signed out', async () => {
    const lines = await getFlavourLines({ kind: 'meme', language: 'en' }, 3);
    expect(lines.length).toBe(3);
    expect(new Set(lines).size).toBe(3);
    expect(await getFlavour({ kind: 'payday-tip', language: 'hinglish' })).toEqual(expect.any(String));
  });
});
