import { describe, expect, it } from 'vitest';
import { matchMember, parseQuickAdd } from './quickadd';
import { parseAmount } from './money';

const members = [
  { id: 'sam', name: 'Sam' },
  { id: 'priya', name: 'Priya' },
  { id: 'jo', name: 'Jo' },
  { id: 'josh', name: 'Josh' },
  { id: 'mj', name: 'Mary Jane' },
];
const all = members.map((m) => m.id);
const p = (s: string, me: string | null = 'sam') => parseQuickAdd(s, members, me);

describe('parseAmount', () => {
  it.each([
    ['48', 4800],
    ['£48', 4800],
    ['12.5', 1250],
    ['12.50', 1250],
    ['0.99', 99],
    ['1,200', 120000],
    ['12,50', 1250],
    ['£3,5', 350],
  ])('%s → %d', (s, v) => expect(parseAmount(s)).toBe(v));
  it.each(['', 'abc', '12.345', '1.2.3', '-5'])('rejects %s', (s) => expect(parseAmount(s)).toBeNull());
});

describe('matchMember', () => {
  it('prefers exact over prefix', () => expect(matchMember('jo', members)?.id).toBe('jo'));
  it('accepts a unique prefix', () => expect(matchMember('pri', members)?.id).toBe('priya'));
  it('rejects an ambiguous prefix', () => expect(matchMember('m', [...members, { id: 'mo', name: 'Mo' }])).toBeNull());
});

describe('parseQuickAdd', () => {
  it('the headline example', () => {
    expect(p('48 dinner, everyone except Jo')).toEqual({
      amount: 4800, title: 'Dinner', among: all.filter((id) => id !== 'jo'), mode: 'except', paidBy: null, unknown: [], currency: null,
    });
  });

  it('defaults to everyone', () => {
    const d = p('£12.50 taxi');
    expect(d.amount).toBe(1250);
    expect(d.title).toBe('Taxi');
    expect(d.among).toEqual(all);
  });

  it('amount can come last', () => {
    const d = p('Big shop at Tesco 63.20');
    expect(d.amount).toBe(6320);
    expect(d.title).toBe('Big shop at Tesco');
  });

  it('excludes several people', () => {
    expect(p('30 pizza except Jo and Priya').among).toEqual(['sam', 'josh', 'mj']);
    expect(p('30 pizza, all but josh, mary jane').among).toEqual(['sam', 'priya', 'jo']);
    expect(p('30 pizza everybody apart from me').among).toEqual(['priya', 'jo', 'josh', 'mj']);
  });

  it('"for" means only those people', () => {
    expect(p('20 drinks for Priya and Jo').among).toEqual(['priya', 'jo']);
    expect(p('20 drinks just me and Josh').among).toEqual(['sam', 'josh']);
  });

  it('"with" includes the person typing', () => {
    expect(p('15 taxi with Priya').among).toEqual(['sam', 'priya']);
  });

  it('reads a payer', () => {
    expect(p('120 airbnb paid by Priya').paidBy).toBe('priya');
    expect(p('Priya paid 120 airbnb').paidBy).toBe('priya');
    const d = p('120 airbnb paid by Priya, except Jo');
    expect(d.paidBy).toBe('priya');
    expect(d.among).not.toContain('jo');
    expect(d.title).toBe('Airbnb');
  });

  it('reports names it could not match', () => {
    const d = p('30 lunch except Bob');
    expect(d.unknown).toEqual(['Bob']);
    expect(d.among).toEqual(all);
  });

  it('copes with no amount and no title', () => {
    expect(p('')).toEqual({ amount: null, currency: null, title: '', among: all, mode: 'everyone', paidBy: null, unknown: [] });
    expect(p('coffee').amount).toBeNull();
  });

  it('does not eat words that merely contain keywords', () => {
    expect(p('40 forest walk tickets').title).toBe('Forest walk tickets');
    expect(p('40 forest walk tickets').among).toEqual(all);
  });
});

describe('quick add in other currencies', () => {
  const q = (s: string, cur = 'GBP') => parseQuickAdd(s, members, 'sam', cur);

  it('reads symbols, codes and words next to the amount', () => {
    expect(q('€48 dinner')).toMatchObject({ amount: 4800, currency: 'EUR', title: 'Dinner' });
    expect(q('48€ dinner')).toMatchObject({ amount: 4800, currency: 'EUR', title: 'Dinner' });
    expect(q('dinner 48 euros, everyone except Jo')).toMatchObject({ amount: 4800, currency: 'EUR', title: 'Dinner', mode: 'except' });
    expect(q('USD 20 taxi')).toMatchObject({ amount: 2000, currency: 'USD', title: 'Taxi' });
    expect(q('20usd taxi')).toMatchObject({ amount: 2000, currency: 'USD', title: 'Taxi' });
    expect(q('$20 taxi')).toMatchObject({ amount: 2000, currency: 'USD' });
  });

  it('uses whole units for yen', () => {
    expect(q('¥3000 ramen')).toMatchObject({ amount: 3000, currency: 'JPY', title: 'Ramen' });
    expect(q('3000 yen ramen')).toMatchObject({ amount: 3000, currency: 'JPY', title: 'Ramen' });
  });

  it("reads the group's own currency too, and plain numbers as no currency", () => {
    expect(q('£12.50 taxi')).toMatchObject({ amount: 1250, currency: 'GBP' });
    expect(q('12.50 taxi')).toMatchObject({ amount: 1250, currency: null });
    expect(q('€30 museum', 'EUR')).toMatchObject({ amount: 3000, currency: 'EUR' });
    // In an Australian-dollar group, "$" means Australian dollars.
    expect(q('$20 taxi', 'AUD')).toMatchObject({ amount: 2000, currency: 'AUD' });
  });

  it('does not take ordinary words for currencies', () => {
    expect(q('48 for Sam and Alex')).toMatchObject({ amount: 4800, currency: null });
    expect(q('pizza 2nd night 30')).toMatchObject({ amount: 3000, currency: null });
    expect(q('try 30 karting')).toMatchObject({ amount: 3000, currency: null });
  });
});
