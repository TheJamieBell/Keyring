/**
 * Turns the numbers into (1) a short "what to look at" list and (2) a plain-text report
 * the owner can paste to Claude for a review. Pure functions: no DOM, no network.
 *
 * The rules are deliberately simple and explained in words. They're prompts to look,
 * not verdicts: with small numbers, one visit can swing a percentage.
 */
import { EVENTS, PAGES, SOURCE_KINDS, VARIANTS, kindOf, type SourceKind } from '../analytics/events';
import { TOOLS } from '../tools';
import GUIDES from '../../scripts/guides.json';

/* ---------- shapes (kept in step with worker/src/gsc.ts) ---------- */

export interface Data {
  days: string[];
  counts: Record<string, Record<string, number>>;
  from: string;
  to: string;
}

export interface Totals { clicks: number; impressions: number; ctr: number; position: number }
export interface SearchReport {
  connected: true;
  site: string;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  totals: Totals;
  prevTotals: Totals;
  daily: { date: string; clicks: number; impressions: number }[];
  queries: { query: string; page: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null; prevImpressions: number }[];
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number; prevImpressions: number }[];
  countries: { country: string; clicks: number; impressions: number }[];
  devices: { device: string; clicks: number; impressions: number }[];
  fetchedAt: string;
}
export interface SearchUnavailable { connected: false; reason: 'not_set' | 'bad_key' | 'auth' | 'no_site' | 'error'; account?: string; detail?: string }
export type Search = SearchReport | SearchUnavailable | null;

export interface Insight {
  /** act: worth doing something about. watch: keep an eye on it. good: working, do more of it. */
  level: 'act' | 'watch' | 'good';
  title: string;
  detail: string;
}

/* ---------- labels ---------- */

export const SOURCE_LABELS: Record<string, string> = {
  google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', ecosia: 'Ecosia', yahoo: 'Yahoo', brave: 'Brave Search', 'search-other': 'Other search engines',
  chatgpt: 'ChatGPT', perplexity: 'Perplexity', claude: 'Claude', gemini: 'Gemini', copilot: 'Copilot',
  reddit: 'Reddit', hn: 'Hacker News', producthunt: 'Product Hunt', indiehackers: 'Indie Hackers', devto: 'dev.to', github: 'GitHub', alternativeto: 'AlternativeTo', saashub: 'SaaSHub',
  x: 'X', linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp',
  email: 'Email', qr: 'A printed QR code', direct: 'Direct (typed, bookmarked or an app)', referral: 'Another website', other: 'Unrecognised tag',
};
export const KIND_LABELS: Record<SourceKind, string> = {
  search: 'Search engines', ai: 'AI assistants', community: 'Communities and directories', social: 'Social', email: 'Email', print: 'Printed QR codes', direct: 'Direct', other: 'Other websites and tags',
};
const guideTitle = new Map(GUIDES.map((g) => [g.slug, g.title as string]));
export const pageLabel = (id: string) => PAGES[id] ?? id;
export const pageTitle = (id: string) => guideTitle.get(id) ?? ({ home: 'Homepage', split: 'Split', qr: 'QR codes', 'qr-wifi': 'Wi-Fi QR codes', privacy: 'Privacy' } as Record<string, string>)[id] ?? id;
export const toolName = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;
/** "https://keyring.site/guides/x" → "/guides/x" */
export const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?keyring\.site/, '') || '/';

/* ---------- maths ---------- */

export function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
export function sum(data: Data, names: string[], days: string[]): number {
  let t = 0;
  for (const n of names) for (const d of days) t += data.counts[n]?.[d] ?? 0;
  return t;
}
export function series(data: Data, names: string[], days: string[]): number[] {
  return days.map((d) => names.reduce((a, n) => a + (data.counts[n]?.[d] ?? 0), 0));
}
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const fmt = (n: number) => n.toLocaleString('en-GB');
const pos = (n: number) => n.toFixed(1);

/** All the numbers the page and the report share, for one period. */
export function measures(data: Data, range: number) {
  const all = dayList(data.from, data.to);
  const now = all.slice(-range);
  const before = all.slice(0, Math.max(0, all.length - range));
  const S = (names: string[]) => sum(data, names, now);
  const B = (names: string[]) => sum(data, names, before);
  /** Total for any set of days. */
  const R = (names: string[], days: string[]) => sum(data, names, days);
  const sources = (VARIANTS.arrived as readonly string[]).map((s) => ({ source: s, kind: kindOf(s), n: S([`arrived:${s}`]), before: B([`arrived:${s}`]) }));
  const kinds = (Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => {
    const names = (SOURCE_KINDS[k] as readonly string[]).map((s) => `arrived:${s}`);
    return { kind: k, n: S(names), before: B(names), names };
  });
  const arrivedAll = sources.map((s) => `arrived:${s.source}`);
  const searchNames = [...SOURCE_KINDS.search].map((s) => `arrived:${s}`);
  const aiNames = [...SOURCE_KINDS.ai].map((s) => `arrived:${s}`);
  const viewNames = ['home_view', 'split_create_view', 'qr_view', ...(VARIANTS.guide_view as readonly string[]).map((g) => `guide_view:${g}`)];
  const landings = Object.keys(PAGES).map((p) => ({ page: p, n: S([`landed:${p}`]), before: B([`landed:${p}`]), search: S([`search_landing:${p}`]) }));
  const JOINED = ['join_picked', 'join_added_self'];
  const COSTS = ['cost_added_quick', 'cost_added_form'];
  const QR_DL = ['qr_download:png', 'qr_download:svg', 'qr_copy'];
  return { all, now, before, S, B, R, sources, kinds, arrivedAll, searchNames, aiNames, viewNames, landings, JOINED, COSTS, QR_DL };
}
export type Measures = ReturnType<typeof measures>;

/* ---------- what to look at ---------- */

export function insights(m: Measures, search: Search, deviceCounted: boolean): Insight[] {
  const out: Insight[] = [];
  const { S, B } = m;
  const outside = S(m.arrivedAll);
  const outsideBefore = B(m.arrivedAll);
  const fromSearch = S(m.searchNames);
  const fromAi = S(m.aiNames);

  // Google Search Console
  if (!search || !search.connected) {
    out.push({
      level: 'act',
      title: 'Connect Google Search Console',
      detail: search && search.reason !== 'not_set'
        ? 'Search Console is set up but not answering yet. See the Google Search section for what to fix.'
        : 'It shows which searches Keyring appears for, where it ranks and how often people click. Steps are in the Google Search section below.',
    });
  } else {
    const t = search.totals;
    if (t.impressions === 0) {
      out.push({ level: 'watch', title: "Google isn't showing Keyring for any searches yet", detail: 'New sites can take weeks. Check pages are indexed in Search Console (URL inspection), and keep earning links from other sites.' });
    } else if (search.prevTotals.impressions && t.impressions >= search.prevTotals.impressions * 1.3) {
      out.push({ level: 'good', title: `Google is showing Keyring more: ${fmt(t.impressions)} times in 28 days, up from ${fmt(search.prevTotals.impressions)}`, detail: 'Whatever was published or linked recently is working. Keep going.' });
    }
    const near = search.queries.filter((q) => q.position >= 8 && q.position <= 20 && q.impressions >= 5).sort((a, b) => b.impressions - a.impressions).slice(0, 3);
    for (const q of near) {
      out.push({ level: 'act', title: `Nearly on page one for "${q.query}" (position ${pos(q.position)})`, detail: `${fmt(q.impressions)} impressions on ${shortUrl(q.page)}. Strengthen that page for this search: answer it directly near the top, use the phrase in a heading, and link to the page from other guides.` });
    }
    const unclicked = search.queries.filter((q) => q.position <= 10 && q.impressions >= 20 && q.ctr < 0.03).sort((a, b) => b.impressions - a.impressions).slice(0, 2);
    for (const q of unclicked) {
      out.push({ level: 'act', title: `On page one for "${q.query}" but rarely clicked (${pct(q.clicks, q.impressions)}%)`, detail: `Rewrite the title and description of ${shortUrl(q.page)} so they match what this searcher wants.` });
    }
    const climbing = search.queries.filter((q) => q.prevPosition !== null && q.prevPosition - q.position >= 5).sort((a, b) => b.impressions - a.impressions).slice(0, 2);
    for (const q of climbing) out.push({ level: 'good', title: `Climbing for "${q.query}": ${pos(q.prevPosition!)} to ${pos(q.position)}`, detail: `${shortUrl(q.page)} is moving up. More links to it, from guides and other sites, can push it further.` });
    const shown = new Set(search.pages.filter((p) => p.impressions > 0).map((p) => shortUrl(p.page).replace(/\/$/, '') || '/'));
    const missing = Object.values(PAGES).filter((p) => p !== '/privacy' && !shown.has(p));
    if (missing.length && t.impressions > 0) {
      out.push({ level: 'watch', title: `${missing.length} ${missing.length === 1 ? 'page has' : 'pages have'} no Google impressions in 28 days`, detail: `${missing.join(', ')}. Check each is indexed in Search Console, and link to them from pages that do show up.` });
    }
  }

  // Where visits come from (our counts)
  if (outside === 0) {
    out.push({ level: 'watch', title: 'No visits from outside counted this period', detail: deviceCounted ? 'Nothing has arrived from another site, a link or a bookmark yet.' : 'Nothing yet. This device is excluded, so your own visits are not in here.' });
  } else {
    if (outsideBefore && outside >= outsideBefore * 1.3) out.push({ level: 'good', title: `Visits up: ${fmt(outside)}, from ${fmt(outsideBefore)} the period before`, detail: 'See the sources below for what drove it.' });
    if (outsideBefore >= 5 && outside <= outsideBefore * 0.7) out.push({ level: 'watch', title: `Visits down: ${fmt(outside)}, from ${fmt(outsideBefore)} the period before`, detail: 'Check whether a one-off post or link drove the earlier number.' });
    if (fromSearch) out.push({ level: 'good', title: `${fmt(fromSearch)} ${fromSearch === 1 ? 'visit' : 'visits'} from search engines (${pct(fromSearch, outside)}% of visits)`, detail: `Google: ${fmt(S(['arrived:google']))}. This is the organic traffic to grow.` });
    if (fromAi) out.push({ level: 'good', title: `AI assistants sent ${fmt(fromAi)} ${fromAi === 1 ? 'visit' : 'visits'}`, detail: 'People are finding Keyring through ChatGPT, Perplexity and the like. Clear, factual pages and FAQs help them recommend it.' });
    const ref = S(['arrived:referral']);
    if (ref) out.push({ level: 'act', title: `Another website sent ${fmt(ref)} ${ref === 1 ? 'visit' : 'visits'}`, detail: 'Someone links to Keyring. Find out who in Search Console (Links) or Cloudflare Web Analytics (referrers), then look for similar sites that might link too.' });
    const other = S(['arrived:other']);
    if (other) out.push({ level: 'watch', title: `${fmt(other)} ${other === 1 ? 'visit' : 'visits'} from a tag Keyring doesn't recognise`, detail: 'A link used a utm_source that isn\'t on the list. Ask Claude to add it so it gets its own line.' });
  }

  // Tools
  const create = S(['split_create_view']);
  const made = S(['group_created']);
  if (create >= 10 && made / create < 0.25) out.push({ level: 'act', title: `Most people who open Split don't start a group (${pct(made, create)}%)`, detail: 'The first Split screen is losing people. Worth a look at what it asks for before anything happens.' });
  const joinViews = S(['join_view']);
  const joined = S(m.JOINED);
  if (joinViews >= 10 && joined / joinViews < 0.5) out.push({ level: 'act', title: `Only ${pct(joined, joinViews)}% of people opening a group link pick their name`, detail: 'Joining should be one tap. Check the join screen on a phone.' });
  const qrViews = S(['qr_view']);
  const qrMade = S(m.QR_DL);
  if (qrViews >= 10 && qrMade / qrViews < 0.2) out.push({ level: 'act', title: `Few QR page visits end in a code (${pct(qrMade, qrViews)}%)`, detail: 'Check the QR page still makes the first code obvious, especially on phones.' });
  const wants = (VARIANTS.tool_want as readonly string[]).map((t) => ({ t, n: S([`tool_want:${t}`]) })).sort((a, b) => b.n - a.n);
  if (wants[0] && wants[0].n >= 3) out.push({ level: 'watch', title: `Most wanted next: ${toolName(wants[0].t)} (${fmt(wants[0].n)} "I want this")`, detail: 'A signal for what to build next. Each new tool is also a new set of searches to rank for.' });
  const miss = S(['home_search_miss']);
  if (miss) out.push({ level: 'watch', title: `${fmt(miss)} homepage ${miss === 1 ? 'search' : 'searches'} found nothing`, detail: "People looked for a tool Keyring doesn't have. The words are never sent, so ask in the feedback form what they wanted." });
  const broke = S(['save_error', 'save_too_large', 'create_error', 'qr_scan_fail']);
  if (broke) out.push({ level: 'act', title: `Something went wrong ${fmt(broke)} ${broke === 1 ? 'time' : 'times'}`, detail: 'See "Things going wrong" below.' });

  if (deviceCounted) out.push({ level: 'watch', title: 'This device is still counted', detail: 'Switch off counting on each phone and browser you use, so these numbers only show other people.' });

  const order = { act: 0, watch: 1, good: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/* ---------- report for Claude ---------- */

const row = (...cells: (string | number)[]) => `| ${cells.map((c) => String(c).replace(/\|/g, '/')).join(' | ')} |`;
const head = (...cells: string[]) => `${row(...cells)}\n${row(...cells.map(() => '---'))}`;

export function report(m: Measures, range: number, search: Search, list: Insight[], deviceCounted: boolean, now = new Date()): string {
  const { S, B } = m;
  const L: string[] = [];
  const first = m.now[0];
  const last = m.now[m.now.length - 1];
  L.push('# Keyring stats report');
  L.push('');
  L.push(`Generated ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC. Our counts: last ${range} days (${first} to ${last}), compared with the ${range} days before.`);
  L.push('Our counts are anonymous daily totals of named events (no people, devices or addresses). "Visits from outside" are counted once per arrival from another site, a link or a bookmark; moving between Keyring pages, reloads and group links are not counted.');
  L.push(`This device is ${deviceCounted ? 'COUNTED (the owner\'s own visits may be included)' : 'not counted'}.`);
  L.push('');
  L.push('Please review this and recommend specific actions to grow organic search traffic and visibility, and any changes to the site.');
  L.push('');

  L.push('## What the page flagged');
  L.push(list.length ? list.map((i) => `- [${i.level}] ${i.title}. ${i.detail}`).join('\n') : '- Nothing flagged.');
  L.push('');

  L.push('## Traffic (our counts)');
  L.push(head('Measure', `Last ${range} days`, `Previous ${range}`));
  L.push(row('Visits from outside', S(m.arrivedAll), B(m.arrivedAll)));
  for (const k of m.kinds) L.push(row(`- ${KIND_LABELS[k.kind]}`, k.n, k.before));
  L.push(row('Page views (homepage, Split, QR, guides)', S(m.viewNames), B(m.viewNames)));
  L.push('');
  const srcs = m.sources.filter((s) => s.n || s.before).sort((a, b) => b.n - a.n);
  if (srcs.length) {
    L.push(head('Source', 'Kind', `Last ${range} days`, 'Previous'));
    for (const s of srcs) L.push(row(SOURCE_LABELS[s.source] ?? s.source, s.kind, s.n, s.before));
    L.push('');
  }
  L.push(head('First page of the visit', 'Path', 'Visits from outside', 'Of which from search/AI', 'Previous'));
  for (const p of [...m.landings].sort((a, b) => b.n - a.n)) L.push(row(pageTitle(p.page), pageLabel(p.page), p.n, p.search, p.before));
  L.push('');
  // Weekly trend, newest last.
  const weeks: string[][] = [];
  for (let i = m.all.length; i > 0; i -= 7) weeks.unshift(m.all.slice(Math.max(0, i - 7), i));
  const W = weeks.filter((w) => w.length === 7).slice(-8);
  if (W.length) {
    L.push('Weekly (week ending):');
    L.push(head('Week ending', 'Visits from outside', 'From search', 'From AI', 'Groups created', 'QR codes made', 'Homepage views'));
    for (const w of W) L.push(row(w[6]!, m.R(m.arrivedAll, w), m.R(m.searchNames, w), m.R(m.aiNames, w), m.R(['group_created'], w), m.R(m.QR_DL, w), m.R(['home_view'], w)));
    L.push('');
  }

  L.push('## Google Search Console');
  if (!search) L.push("Couldn't load.", '');
  else if (!search.connected) L.push(`Not connected (${search.reason}${search.detail ? `: ${search.detail}` : ''}).`, '');
  else {
    const t = search.totals, p = search.prevTotals;
    L.push(`Property ${search.site}. 28 days ${search.from} to ${search.to}, compared with ${search.prevFrom} to ${search.prevTo}. Fetched ${search.fetchedAt.slice(0, 16).replace('T', ' ')} UTC.`);
    L.push(head('Measure', 'Last 28 days', 'Previous 28'));
    L.push(row('Clicks', t.clicks, p.clicks));
    L.push(row('Impressions', t.impressions, p.impressions));
    L.push(row('CTR', `${(t.ctr * 100).toFixed(1)}%`, `${(p.ctr * 100).toFixed(1)}%`));
    L.push(row('Average position', pos(t.position), pos(p.position)));
    L.push('');
    if (search.queries.length) {
      L.push('Searches (top 40 by impressions), with the page Google showed:');
      L.push(head('Search', 'Page', 'Impressions', 'Clicks', 'CTR', 'Position', 'Previous position'));
      for (const q of [...search.queries].sort((a, b) => b.impressions - a.impressions).slice(0, 40)) {
        L.push(row(q.query, shortUrl(q.page), q.impressions, q.clicks, `${(q.ctr * 100).toFixed(1)}%`, pos(q.position), q.prevPosition === null ? 'new' : pos(q.prevPosition)));
      }
      L.push('');
    }
    if (search.pages.length) {
      L.push(head('Page', 'Impressions', 'Clicks', 'CTR', 'Position', 'Previous impressions'));
      for (const pg of search.pages) L.push(row(shortUrl(pg.page), pg.impressions, pg.clicks, `${(pg.ctr * 100).toFixed(1)}%`, pos(pg.position), pg.prevImpressions));
      L.push('');
    }
    if (search.countries.length) L.push(`Countries (impressions): ${search.countries.map((c) => `${c.country.toUpperCase()} ${c.impressions}`).join(', ')}.`);
    if (search.devices.length) L.push(`Devices (impressions): ${search.devices.map((d) => `${d.device.toLowerCase()} ${d.impressions}`).join(', ')}.`);
    L.push('');
  }

  L.push('## Tools (our counts)');
  L.push(head('Measure', `Last ${range} days`, 'Previous'));
  const tools: [string, string[]][] = [
    ['Homepage views', ['home_view']],
    ['Split: create screen views', ['split_create_view']],
    ['Split: groups created', ['group_created']],
    ['Split: join screen views', ['join_view']],
    ['Split: people joined', m.JOINED],
    ['Split: costs added', m.COSTS],
    ['Split: payments recorded', ['payment_recorded']],
    ['Split: groups all square', ['all_square']],
    ['QR: page views', ['qr_view']],
    ['QR: codes downloaded or copied', m.QR_DL],
    ['Guide views (all guides)', (VARIANTS.guide_view as readonly string[]).map((g) => `guide_view:${g}`)],
    ['Homepage searches with no result', ['home_search_miss']],
    ['Feedback form clicks', ['feedback_click', 'suggest_click']],
  ];
  for (const [label, names] of tools) L.push(row(label, S(names), B(names)));
  L.push('');
  const guides = (VARIANTS.guide_view as readonly string[]).map((g) => ({ g, n: S([`guide_view:${g}`]) })).sort((a, b) => b.n - a.n);
  L.push(`Guide views: ${guides.map((x) => `${x.g} ${x.n}`).join(', ')}.`);
  const wants = (VARIANTS.tool_want as readonly string[]).map((t) => ({ t, n: S([`tool_want:${t}`]) })).sort((a, b) => b.n - a.n);
  L.push(`"I want this": ${wants.map((x) => `${toolName(x.t)} ${x.n}`).join(', ')}.`);
  const health = ['save_conflict', 'save_too_large', 'rate_limited', 'save_error', 'offline_seen', 'create_error', 'group_missing', 'qr_scan_fail'];
  L.push(`Problems: ${health.map((h) => `${EVENTS[h as keyof typeof EVENTS]} ${S([h])}`).join(', ')}.`);
  L.push('');

  L.push('## Site pages');
  L.push(Object.entries(PAGES).map(([id, path]) => `- ${path}: ${pageTitle(id)}`).join('\n'));
  L.push(`Live tools: ${TOOLS.filter((t) => t.status === 'live').map((t) => t.name).join(', ')}. Coming soon: ${TOOLS.filter((t) => t.status !== 'live').map((t) => t.name).join(', ')}.`);
  return L.join('\n');
}
