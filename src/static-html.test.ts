// Runs in Node (vitest), so it's excluded from the browser type-check in tsconfig.json.
/**
 * The HTML that search engines, link previews and AI crawlers read before (or without)
 * JavaScript. It must say the same as the app, and match what's actually available.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOLS } from './tools';
import ABOUT from './content/split-about.json';
import FAQ from './content/split-faq.json';
import { exampleSentences } from './content/example';
import { expenseShares, netBalances, simplifyDebts } from './core/balances';
import type { Expense } from './core/model';
import { mascotSvg } from './ui/mascot';
import GUIDES from '../scripts/guides.json';
import WIFI_FAQ from './qr/faq-wifi.json';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe('Split page static content', () => {
  const html = readFileSync('split/index.html', 'utf8');
  const block = /<!--SPLIT-STATIC-->([\s\S]*?)<!--\/SPLIT-STATIC-->/.exec(html)?.[1] ?? '';

  it('sits inside #app, so the app replaces it, and is removable by id on group links', () => {
    expect(html).toContain('<div id="app"><!--SPLIT-STATIC--><main class="page prerender" id="prerender">');
  });

  it('has the same heading, steps and every FAQ answer as the app', () => {
    expect(block).toContain(`<h1>${esc(ABOUT.title)}</h1>`);
    expect(block).toContain(`<p class="lede">${esc(ABOUT.lede)}</p>`);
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

  it("uses the app's own mascot in the header, so nothing jumps when the app takes over", () => {
    expect(block).toContain(`<a class="wordmark" href="/"><span class="mascot">${mascotSvg('hello')}</span>Keyring</a>`);
  });

  it('links Guides to the guides hub', () => {
    expect(block).toContain('<a href="/guides">Guides</a>');
  });
});

/**
 * Pages written by scripts/build-guides.mjs. The generator runs in a scratch copy of its inputs,
 * so these tests check what it makes now, without touching the files in the repo.
 */
describe('generated pages', () => {
  let dir = '';
  const out = (file: string) => readFileSync(join(dir, file), 'utf8');
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'keyring-guides-'));
    for (const f of ['scripts/guides.json', 'scripts/build-guides.mjs', 'src/content', 'src/qr/faq.json', 'src/qr/faq-wifi.json', 'split/index.html', 'qr/index.html', 'index.html']) {
      cpSync(f, join(dir, f), { recursive: true });
    }
    execFileSync(process.execPath, ['scripts/build-guides.mjs'], { cwd: dir, stdio: 'pipe' });
  });
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('has a guides hub that links every guide', () => {
    const hub = out('guides/index.html');
    expect(hub).toContain('<link rel="canonical" href="https://keyring.site/guides">');
    for (const g of GUIDES) expect(hub).toContain(`<a class="hub__item" href="/guides/${g.slug}"><span class="hub__title">${esc(g.title)}</span>`);
    expect(hub).not.toContain('data-guide=');
  });

  it.each(GUIDES.map((g) => g.slug))('guide %s makes no blanket privacy claims and uses its tool colour', (slug) => {
    const html = out(`guides/${slug}/index.html`);
    expect(html).not.toMatch(/No trace|No tracking|no tracking|Nothing left behind/);
    const colours = [...html.matchAll(/--c: var\(--([a-z]+)\)/g)].map((m) => m[1]);
    expect(colours.length).toBeGreaterThan(0);
    for (const c of colours) expect(['brass', 'pink']).toContain(c);
    const tool = GUIDES.find((g) => g.slug === slug)!.tool;
    expect(html).toContain(`class="wrap guide" style="--c: var(--${tool === 'qr' ? 'pink' : 'brass'})"`);
    expect(html).toContain('<a href="/guides">Guides</a>');
    expect(html).toContain('We count anonymous totals only.');
  });

  it('builds the Wi-Fi page with its own FAQ and its own structured data', () => {
    const wifi = out('qr/wifi/index.html');
    const faq = /<div class="faq" id="qr-faq">([\s\S]*?)<\/div>/.exec(wifi)?.[1] ?? '';
    expect(faq.match(/<details>/g)?.length).toBe(WIFI_FAQ.length);
    const ld = [...wifi.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [JSON.parse(m[1]!)].flat());
    const app = ld.find((x) => x['@type'] === 'WebApplication');
    expect(app?.url).toBe('https://keyring.site/qr/wifi');
    expect(wifi).toContain('<link rel="canonical" href="https://keyring.site/qr/wifi">');
  });

  it('lists every guide, and the hub, in llms.txt and the sitemap', () => {
    const llms = out('public/llms.txt');
    const sitemap = out('public/sitemap.xml');
    expect(llms).toContain('Guides index: https://keyring.site/guides');
    expect(sitemap).toContain('<loc>https://keyring.site/guides</loc>');
    for (const g of GUIDES) {
      expect(llms).toContain(`(https://keyring.site/guides/${g.slug})`);
      expect(sitemap).toContain(`<loc>https://keyring.site/guides/${g.slug}</loc>`);
    }
    expect(llms).not.toMatch(/No trace|No tracking|nothing left behind|scan tracking/i);
  });

  it('writes the guide slug list the analytics allowlist uses', () => {
    expect(JSON.parse(out('src/content/guide-slugs.json'))).toEqual(GUIDES.map((g) => g.slug));
  });
});

describe('404 page', () => {
  const html = readFileSync('404.html', 'utf8');
  it('is not indexed, and offers both tools and the guides instead of a dead end', () => {
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('href="/split"');
    expect(html).toContain('href="/qr"');
    expect(html).toContain('<a href="/guides">Guides</a>');
    expect(html).toContain('We count anonymous totals only.');
  });
});

describe('homepage static content', () => {
  const html = readFileSync('index.html', 'utf8');

  it('has a tool tag for exactly the live tools, matching the registry', () => {
    const tags = [...html.matchAll(/<a class="tag" href="([^"]+)"[^>]*data-static-tool="([^"]+)"[\s\S]*?class="tag__name">([^<]+)<\/h2>/g)];
    const live = TOOLS.filter((t) => t.status === 'live');
    expect(tags.map((c) => c[2]).sort()).toEqual(live.map((t) => t.id).sort());
    for (const [, href, id, name] of tags) {
      const t = live.find((x) => x.id === id)!;
      expect([href, name]).toEqual([t.href, t.name]);
    }
  });

  it('lists every coming-soon tool under "Coming next" before JavaScript runs', () => {
    const list = /<ul class="next__list" id="next-list">([\s\S]*?)<\/ul>/.exec(html)![1]!;
    const names = [...list.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
    expect(names).toEqual(TOOLS.filter((t) => t.status === 'coming-soon').map((t) => t.name));
  });

  it('describes privacy accurately: no blanket "no tracking" or "no trace" claims', () => {
    const body = html.slice(html.indexOf('<body'));
    expect(body).not.toMatch(/No tracking|No trace|Nothing that tracks you/);
    expect(html).toContain('We count anonymous totals only.');
  });

  it('makes no claims about payments or paid extras', () => {
    expect(html).not.toMatch(/Stripe|one-off unlock|purchase/i);
  });
});
