// Runs in Node (vitest), so it's excluded from the browser type-check in tsconfig.json.
/**
 * The HTML that search engines, link previews and AI crawlers read before (or without)
 * JavaScript. It must say the same as the app, and match what's actually available.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOLS } from './tools';
import ABOUT from './content/split-about.json';
import FAQ from './content/split-faq.json';
import { exampleSentences } from './content/example';
import { expenseShares, netBalances, simplifyDebts } from './core/balances';
import type { Expense } from './core/model';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe('Split page static content', () => {
  const html = readFileSync('split/index.html', 'utf8');
  const block = /<!--SPLIT-STATIC-->([\s\S]*?)<!--\/SPLIT-STATIC-->/.exec(html)?.[1] ?? '';

  it('sits inside #app, so the app replaces it, and is removable by id on group links', () => {
    expect(html).toContain('<div id="app"><!--SPLIT-STATIC--><main class="page prerender" id="prerender">');
  });

  it('has the same heading, steps and every FAQ answer as the app', () => {
    expect(block).toContain(`<h1>${esc(ABOUT.title)}</h1>`);
    for (const [b, t] of ABOUT.steps) expect(block).toContain(`<b>${esc(b!)}</b>${esc(t!)}`);
    for (const { q, a } of FAQ) {
      expect(block).toContain(esc(q));
      expect(block).toContain(esc(a));
    }
  });

  it('has the worked example, in the same words as the app', () => {
    const s = exampleSentences();
    expect(block).toContain(`<h2>${esc(ABOUT.example.title)}</h2>`);
    for (const t of [...s.costs, s.shares, ...s.transfers, ABOUT.example.outro]) expect(block).toContain(esc(t));
  });

  it("worked example figures are what Keyring's own balance code works out", () => {
    const ex = ABOUT.example;
    const members = ex.people.map((id) => ({ id, name: id }));
    const order = new Map(ex.people.map((id, i) => [id, i] as const));
    const expenses: Expense[] = ex.costs.map((c, i) => ({
      id: `e${i}`, title: c.what, amount: c.amount, paidBy: c.paidBy, split: { kind: 'equal', among: c.among },
      createdAt: 0, createdBy: c.paidBy, updatedAt: 0,
    }));
    const shares = new Map<string, number>();
    for (const e of expenses) for (const [id, v] of expenseShares(e, order)) shares.set(id, (shares.get(id) ?? 0) + v);
    expect(Object.fromEntries(shares)).toEqual(ex.shares);
    const transfers = simplifyDebts(netBalances({ members, expenses, settlements: [] }));
    expect(transfers).toEqual(ex.transfers);
  });

  it('contains no scripts, forms or anything group-specific', () => {
    expect(block).not.toMatch(/<script|<form|<input|\/g\//);
  });
});

describe('homepage static content', () => {
  const html = readFileSync('index.html', 'utf8');

  it('has a fallback card for exactly the live tools, matching the registry', () => {
    const cards = [...html.matchAll(/<a class="card" href="([^"]+)"[^>]*data-static-tool="([^"]+)"[\s\S]*?class="card__name">([^<]+)<\/h3><p class="card__desc">([^<]+)</g)];
    const live = TOOLS.filter((t) => t.status === 'live');
    expect(cards.map((c) => c[2]).sort()).toEqual(live.map((t) => t.id).sort());
    for (const [, href, id, name, desc] of cards) {
      const t = live.find((x) => x.id === id)!;
      expect([href, name, desc!.replace(/&#39;|&apos;/g, "'")]).toEqual([t.href, t.name, t.description]);
    }
  });

  it('lists every coming-soon tool and says how many are ready', () => {
    const soon = TOOLS.filter((t) => t.status === 'coming-soon');
    const card = /data-static-tool="soon"[\s\S]*?<p class="card__desc">([^<]+)</.exec(html)![1]!.toLowerCase();
    for (const t of soon) expect(card).toContain(t.name.toLowerCase().replace(/s$/, ''));
    const n = TOOLS.filter((t) => t.status === 'live').length;
    expect(html).toContain(`${['None', 'One', 'Two', 'Three', 'Four', 'Five'][n]} ${n === 1 ? 'is' : 'are'} ready now`);
  });

  it('makes no claims about payments or paid extras', () => {
    expect(html).not.toMatch(/Stripe|one-off unlock|purchase/i);
  });
});
