/**
 * Labels, one period's numbers ("snapshot") and the automatic observations.
 * Pure functions: no DOM, no network.
 *
 * Observations are prompts to look, not verdicts. They:
 *  - only compare like with like (complete days with complete days), and say when they can't
 *  - stay quiet, or say "small sample", below the evidence thresholds in the private settings
 *  - describe separate counts as separate counts. Anonymous daily totals can't follow a person
 *    from one step to the next, so nothing here claims people "dropped off" or "converted".
 *  - never say one thing caused another
 */
import { DEFINITION_CHANGES, EVENTS, PAGES, PLACEMENT_LABELS, SOURCE_KINDS, VARIANTS, VARIANT_LABELS, kindOf, type SourceKind } from '../analytics/events';
import { PRODUCTS } from '../analytics/products';
import { TOOLS } from '../tools';
import GUIDES from '../../scripts/guides.json';
import { DEFAULT_THRESHOLDS, type StatsConfig, type Thresholds } from './config';
import { SETS, counter, targetProgress, type Counter, type Data, type TargetProgress } from './metrics';
import { change, period, type Change, type Period, type PeriodId } from './periods';
import { findings, shortUrl, type Search, type SearchReport } from './search';

/* ---------- labels ---------- */

export const SOURCE_LABELS: Record<string, string> = {
  google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', ecosia: 'Ecosia', yahoo: 'Yahoo', brave: 'Brave Search', 'search-other': 'Other search engines',
  chatgpt: 'ChatGPT', perplexity: 'Perplexity', claude: 'Claude', gemini: 'Gemini', copilot: 'Copilot',
  reddit: 'Reddit', hn: 'Hacker News', producthunt: 'Product Hunt', indiehackers: 'Indie Hackers', devto: 'dev.to', github: 'GitHub', alternativeto: 'AlternativeTo', saashub: 'SaaSHub',
  x: 'X', linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp',
  email: 'Email', qr: 'A printed QR code', direct: 'Direct or unknown', referral: 'Another website', other: 'Unrecognised tag',
};
export const KIND_LABELS: Record<SourceKind, string> = {
  search: 'Search engines', ai: 'AI assistants', community: 'Communities and directories', social: 'Social', email: 'Email', print: 'Printed QR codes', direct: 'Direct or unknown', other: 'Other websites and unrecognised tags',
};
const guideTitle = new Map(GUIDES.map((g) => [g.slug, g.title as string]));
export const pageLabel = (id: string) => PAGES[id] ?? id;
export const pageTitle = (id: string) => guideTitle.get(id) ?? ({ home: 'Homepage', split: 'Split', qr: 'QR codes', 'qr-wifi': 'Wi-Fi QR codes', privacy: 'Privacy' } as Record<string, string>)[id] ?? id;
export const toolName = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;
export { shortUrl };

/** A readable label for any event name. */
export function eventLabel(n: string): string {
  if (n in EVENTS) return EVENTS[n as keyof typeof EVENTS];
  const [k, v = ''] = n.split(':') as [keyof typeof VARIANTS, string];
  const base = VARIANT_LABELS[k] ?? k;
  let label = v;
  if (k === 'tool_open' || k === 'tool_want') label = toolName(v);
  else if (k === 'arrived') label = SOURCE_LABELS[v] ?? v;
  else if (k === 'landed' || k === 'search_landing' || k === 'guide_view') label = pageTitle(v);
  else if (k === 'arrived_to') { const [kind, page] = v.split('.') as [SourceKind, string]; label = `${KIND_LABELS[kind] ?? kind} → ${pageTitle(page)}`; }
  else if (k === 'tool_from') { const [tool, place] = v.split('.') as [string, keyof typeof PLACEMENT_LABELS]; label = `${toolName(tool)} from ${PLACEMENT_LABELS[place] ?? place}`; }
  return `${base}: ${label}`;
}

/** Every allowed event name, in a stable order. */
export const ALL_EVENTS = [...Object.keys(EVENTS), ...Object.entries(VARIANTS).flatMap(([k, vs]) => (vs as readonly string[]).map((v) => `${k}:${v}`))];

const fmt = (n: number) => n.toLocaleString('en-GB');
const plural = (n: number, one: string, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;

/* ---------- one period's numbers ---------- */

export interface Compared {
  now: number | null;
  before: number | null;
  change: Change;
  /** Why the comparison needs care, if it does. */
  caveat: string | null;
}

export function snapshot(data: Data, now: Date, id: PeriodId) {
  const c = counter(data, now);
  const p = period(id, now, c.start);
  const S = (names: string[]) => c.measured(names, p.from, p.to).value;
  const B = (names: string[]) => (p.prevFrom ? c.measured(names, p.prevFrom, p.prevTo).value : null);
  const cmp = (names: string[]): Compared => {
    const a = c.measured(names, p.from, p.to);
    const b = p.prevFrom ? c.measured(names, p.prevFrom, p.prevTo) : { value: null, coverage: 0 };
    let caveat: string | null = null;
    if (a.value === null) caveat = 'Not measured in this period.';
    else if (a.coverage < 1) caveat = `Only measured from ${c.sinceAny(names)}.`;
    else if (p.prevFrom && b.value === null) caveat = 'Not measured in the earlier period.';
    else if (p.prevFrom && b.coverage < 1) caveat = 'The earlier period was only partly measured.';
    else if (p.partial && p.prevFrom) caveat = 'Today is partial; compared with a complete day.';
    const before = p.prevFrom && b.coverage === 1 ? b.value : null;
    return { now: a.value, before, change: change(a.value ?? 0, before), caveat };
  };
  return { c, p, S, B, cmp };
}
export type Snapshot = ReturnType<typeof snapshot>;

/* ---------- observations ---------- */

export type Level = 'problem' | 'investigate' | 'monitor' | 'positive';
export const LEVEL_TEXT: Record<Level, string> = { problem: 'Technical problem', investigate: 'Worth investigating', monitor: 'Keep an eye on', positive: 'Positive' };

export interface Insight {
  level: Level;
  title: string;
  detail: string;
  /** Below the evidence threshold: read as a hint only. */
  small?: boolean;
}

export interface ObserveInput {
  snap: Snapshot;
  search: Search;
  config: StatsConfig;
  deviceCounted: boolean;
  targets: TargetProgress[];
}

export function observe({ snap, search, config, deviceCounted, targets }: ObserveInput): Insight[] {
  const th: Thresholds = config.thresholds ?? DEFAULT_THRESHOLDS;
  const { S, cmp, p, c } = snap;
  const out: Insight[] = [];
  const v = (names: string[]) => S(names) ?? 0;

  // Data completeness first: it changes how everything else reads.
  if (p.unavailable) out.push({ level: 'monitor', title: `${p.label} is not available`, detail: p.unavailable });
  if (p.coverage < 1 && p.coverage > 0) out.push({ level: 'monitor', title: `Only part of this period was measured`, detail: `Counting began ${c.start}, so ${Math.round(p.coverage * 100)}% of the days in ${p.label.toLowerCase()} have data.` });
  const unmeasured = ['create_start', 'qr_made:link', 'tool_from:split.home-tag', 'next_seen'].filter((n) => c.sinceOf(n) === null);
  if (unmeasured.length) out.push({ level: 'monitor', title: 'Some newer measurements have not started yet', detail: 'Source-by-page, campaigns, tool-link placement, QR generation, export checks, setup starts and "Coming next" exposure begin on the first day the updated site sends them. Until then they show as "not measured", not zero.' });
  if (deviceCounted) out.push({ level: 'monitor', title: 'This device is counted', detail: 'Switch off counting on each browser you use, so these numbers show other people. It only applies to the browser it is set in.' });

  // Traffic
  const vis = cmp(SETS.arrived);
  if (vis.now === 0) out.push({ level: 'monitor', title: 'No outside visits counted in this period', detail: 'Nothing has arrived from another site, a link or a bookmark.' });
  else if (vis.now !== null && vis.before !== null && vis.change.pct !== null && Math.abs(vis.change.pct) >= 30) {
    const enough = vis.before >= th.minChange;
    out.push({
      level: vis.change.abs! > 0 ? 'positive' : 'monitor',
      title: `Outside visits ${vis.change.abs! > 0 ? 'up' : 'down'}: ${fmt(vis.now)}, against ${fmt(vis.before)} in the period before`,
      detail: enough ? 'See Acquisition for which sources moved.' : `Fewer than ${th.minChange} visits in the earlier period, so this change is within normal noise.`,
      small: !enough,
    });
  }
  // New sources
  if (p.prevFrom) {
    for (const src of VARIANTS.arrived as readonly string[]) {
      const k = cmp([`arrived:${src}`]);
      if (k.now && k.before === 0 && src !== 'direct') out.push({ level: 'positive', title: `First recorded visits from ${SOURCE_LABELS[src] ?? src} in this comparison (${fmt(k.now)})`, detail: 'None in the earlier period.', small: k.now < 3 });
    }
  }
  const other = v(['arrived:other']);
  if (other) out.push({ level: 'monitor', title: `${plural(other, 'visit')} from a utm_source that isn't on the list`, detail: 'Add the source to events.ts so it gets its own line. The value itself is never recorded.' });
  const otherCampaign = v(['campaign:other']);
  if (otherCampaign) out.push({ level: 'monitor', title: `${plural(otherCampaign, 'visit')} with an unlisted utm_campaign`, detail: 'Add the label to CAMPAIGNS in events.ts before using it in links. The value itself is never recorded.' });

  // Google
  if (!search || !search.connected) {
    out.push({ level: 'investigate', title: 'Search Console is not connected', detail: search && search.reason !== 'not_set' ? 'It is set up but not answering. See Organic search.' : 'Steps are in Organic search.' });
  } else {
    const f = findings(search, th.minImpressions);
    if (search.totals.impressions === 0) out.push({ level: 'monitor', title: 'No Google impressions in the last 28 days', detail: 'New sites can take weeks. Check pages are indexed.' });
    else if (search.prevTotals.impressions >= th.minImpressions && search.totals.impressions >= search.prevTotals.impressions * 1.3) {
      out.push({ level: 'positive', title: `Google impressions up: ${fmt(search.totals.impressions)} in 28 days, against ${fmt(search.prevTotals.impressions)}`, detail: 'Search Console, 28 days ending two days ago.' });
    }
    for (const q of f.nearly.slice(0, 3)) {
      out.push({ level: 'investigate', title: `"${q.query}" averages position ${q.position.toFixed(1)} on ${shortUrl(q.page)}`, detail: `${plural(q.impressions, 'impression')}, ${plural(q.clicks, 'click')} in 28 days. Positions 5 to 20 are often the closest to more clicks; the page may be worth strengthening for this search.` });
    }
    const noClick = f.noClicks.filter((q) => q.impressions >= th.minImpressions);
    if (noClick.length) out.push({ level: 'monitor', title: `${plural(noClick.length, 'search', 'searches')} with ${th.minImpressions}+ impressions and no clicks`, detail: noClick.slice(0, 3).map((q) => `"${q.query}" (${fmt(q.impressions)}, position ${q.position.toFixed(1)})`).join('; ') + '. Titles and descriptions may not match what these searchers want, or the position is too low to be seen.' });
    if (f.pagesWithout.length && search.totals.impressions > 0) out.push({ level: 'monitor', title: `${plural(f.pagesWithout.length, 'public page')} with no Google impressions in 28 days`, detail: `${f.pagesWithout.join(', ')}. Check each is indexed (see the index table if available).` });
  }

  // Product usage (separate counts, never a funnel)
  for (const prod of PRODUCTS) {
    const views = v(prod.views);
    const primary = cmp(prod.primary.events);
    if (views >= th.minEvents && primary.now !== null && primary.now / views < 0.25) {
      out.push({ level: 'investigate', title: `${prod.name}: ${plural(primary.now, prod.primary.label.toLowerCase().replace(/s$/, ''), prod.primary.label.toLowerCase())} recorded alongside ${fmt(views)} page views`, detail: 'These are separate anonymous counts, not the same people moving through steps. Further investigation (for example trying the page on a phone) may be useful.' });
    } else if (views > 0 && views < th.minEvents && primary.now !== null) {
      out.push({ level: 'monitor', title: `${prod.name}: ${plural(primary.now, prod.primary.label.toLowerCase().replace(/s$/, ''), prod.primary.label.toLowerCase())} and ${plural(views, 'page view')}`, detail: `Fewer than ${th.minEvents} page views, too few to read anything into the ratio.`, small: true });
    }
    if (primary.now !== null && primary.before !== null && primary.before >= th.minChange && primary.change.pct !== null && Math.abs(primary.change.pct) >= 30) {
      out.push({ level: primary.change.abs! > 0 ? 'positive' : 'monitor', title: `${prod.name}: ${prod.primary.label.toLowerCase()} ${primary.change.abs! > 0 ? 'up' : 'down'} (${primary.change.text})`, detail: `${fmt(primary.now)} against ${fmt(primary.before)} in the period before.` });
    }
  }
  const joinViews = v(['join_view']);
  const joins = v(SETS.joins);
  if (joinViews >= th.minEvents && joins / joinViews < 0.5) out.push({ level: 'investigate', title: `Split: ${plural(joins, 'join event')} recorded alongside ${plural(joinViews, 'join screen view')}`, detail: 'Separate counts; some people view the join screen more than once. Further investigation may be useful.' });

  // Interest in upcoming tools
  const wants = (VARIANTS.tool_want as readonly string[]).map((t) => ({ t, n: v([`tool_want:${t}`]) })).sort((a, b) => b.n - a.n);
  const totalWants = wants.reduce((a, w) => a + w.n, 0);
  if (wants[0]?.n) out.push({ level: totalWants >= th.minEvents ? 'positive' : 'monitor', title: `Most "I want this" taps: ${toolName(wants[0].t)} (${fmt(wants[0].n)} of ${fmt(totalWants)})`, detail: 'Taps, not unique people or validated demand: one person can tap several tools.', small: totalWants < th.minEvents });

  // Reliability: confirmed technical problems vs things to look into
  const technical = ['create_problem:network', 'save_error', 'save_too_large', 'qr_export_fail:png', 'qr_export_fail:svg', 'qr_export_fail:copy', 'link_problem:wrong-key'];
  const tech = v(technical);
  if (tech >= 3) out.push({ level: 'problem', title: `${plural(tech, 'technical failure')} recorded`, detail: 'Network or save failures, exports that failed, or links whose key did not fit. See Reliability for the breakdown.' });
  else if (tech > 0) out.push({ level: 'monitor', title: `${plural(tech, 'technical failure')} recorded`, detail: 'A few can be normal (patchy phone signal). See Reliability.', small: true });
  const failedChecks = v(['qr_checked:fail']);
  if (failedChecks) out.push({ level: 'investigate', title: `${plural(failedChecks, 'exported QR code')} had failed the scan check`, detail: 'People exported codes that the page could not read back, usually low-contrast colours.' });

  // Targets
  for (const t of targets) {
    if (t.status !== 'in progress' || t.current === null || t.linearPace === null || t.linearPace === 0) continue;
    const ratio = t.current / t.linearPace;
    if (ratio >= 1.1) out.push({ level: 'positive', title: `Ahead of a straight-line pace: ${t.label}`, detail: `${fmt(t.current)} of ${fmt(t.target.target)}; a straight line would be at ${fmt(t.linearPace)}. Not a forecast.` });
    else if (ratio < 0.75) out.push({ level: 'monitor', title: `Behind a straight-line pace: ${t.label}`, detail: `${fmt(t.current)} of ${fmt(t.target.target)}; a straight line would be at ${fmt(t.linearPace)}. Growth is rarely a straight line; this is context, not a forecast.` });
  }

  const order: Record<Level, number> = { problem: 0, investigate: 1, monitor: 2, positive: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/* ---------- reconciling Google's clicks with our Google arrivals ---------- */

export const DISCREPANCY_REASONS = [
  'Opt-outs: browsers sending Global Privacy Control or Do Not Track are never counted by us. GPC is on by default in Brave, DuckDuckGo\'s browser and Firefox private windows. Google still counts their clicks.',
  'Blockers: content blockers can stop the page\'s small counting request (/api/e). Google counts the click in its own results page first.',
  'Excluded: the owner\'s "don\'t count this device" browsers, and anything that looks automated, are not counted by us.',
  'Leaving fast: a click counts in Google even if the visitor leaves before our script loads and sends (counts are sent within 4 seconds or when the page is hidden).',
  'Reloads and back/forward are not new arrivals for us. Google may count a second click from the results page.',
  'Missing referrer: apps and some browsers drop the referrer, so a Google click arrives as "direct or unknown". A tagged link (utm_source) also takes priority over the referrer.',
  'Days: Search Console uses Pacific-time days and is about two days behind with provisional recent days; ours are UTC days and live. Only compare complete days older than three days.',
  'Scope: Search Console includes Google Images, Discover and other Google surfaces that reach the domain property; we count any Google host as Google.',
];

/** Day-by-day comparison for days both sources have settled. */
export function reconcile(c: Counter, search: SearchReport) {
  const settledTo = search.firstIncompleteDate ? addDaysStr(search.firstIncompleteDate, -1) : addDaysStr(search.to, -2);
  const from = search.from > c.start ? search.from : c.start;
  const rows = search.daily.filter((d) => d.date >= from && d.date <= settledTo).map((d) => ({ date: d.date, gscClicks: d.clicks, ours: c.at(['arrived:google'], d.date) }));
  const gsc = rows.reduce((a, r) => a + r.gscClicks, 0);
  const ours = rows.reduce((a, r) => a + r.ours, 0);
  return { from, to: settledTo, rows, gsc, ours };
}
const addDaysStr = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/* ---------- everything the page and the report need ---------- */

export function computeTargets(data: Data, search: Search, now: Date): TargetProgress[] {
  const c = counter(data, now);
  const s = search && search.connected ? search : null;
  return (data.config?.targets ?? []).map((t) => targetProgress(t, c, s));
}

export { DEFINITION_CHANGES, kindOf, SOURCE_KINDS };
export type { Period, PeriodId };
