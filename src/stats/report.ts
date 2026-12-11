/**
 * The downloadable growth report (Markdown), plus JSON and CSV exports.
 *
 * Written for someone who can't see the dashboard: every section has its raw table, its
 * definitions and its limits, so the numbers can be checked and recalculated independently.
 * Pure function: no DOM, no network.
 */
import { ADDED_IN, CAMPAIGNS, DEFINITION_CHANGES, DEFS_VERSION, EVENTS, PAGES, PLACEMENTS, PLACEMENT_LABELS, SOURCE_KINDS, VARIANTS, type SourceKind } from '../analytics/events';
import { PRODUCTS } from '../analytics/products';
import { TOOLS } from '../tools';
import { TARGET_METRICS } from './config';
import {
  ALL_EVENTS, DISCREPANCY_REASONS, KIND_LABELS, LEVEL_TEXT, SOURCE_LABELS, eventLabel, observe, pageLabel, pageTitle, reconcile, snapshot, toolName,
  type Insight, type Snapshot,
} from './insights';
import { SETS, counter, type Data, type TargetProgress } from './metrics';
import { PERIOD_IDS, PERIOD_NOTES, addDays, dayList, months, peaks, period, rolling7, share, weeks, type PeriodId } from './periods';
import { BRAND_LABELS, SEARCH_NOTES, brandOf, findings, shortUrl, type Index, type Search } from './search';

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? 'not measured' : n.toLocaleString('en-GB'));
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const pos = (x: number | null) => (x ? x.toFixed(1) : '–');
const cell = (c: string | number | null) => String(c ?? '–').replace(/\|/g, '/').replace(/\n/g, ' ');
const row = (...cells: (string | number | null)[]) => `| ${cells.map(cell).join(' | ')} |`;
/** A Markdown table, always preceded by a blank line so every renderer treats it as a table. */
const table = (head: string[], rows: (string | number | null)[][], empty = '_None._') =>
  '\n' + (rows.length ? [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n') : empty);

export interface ReportInput {
  data: Data;
  search: Search;
  index: Index;
  deviceCounted: boolean;
  targets: TargetProgress[];
  /** The period the dashboard was showing; the report also always includes the others. */
  focus: PeriodId;
  now?: Date;
}

/** The periods every report shows side by side. */
const REPORT_PERIODS: PeriodId[] = ['today', 'yesterday', 'd7', 'd14', 'd30', 'd90', 'all'];

export function report(input: ReportInput): string {
  const { data, search, index, deviceCounted, targets, focus } = input;
  const now = input.now ?? new Date();
  const c = counter(data, now);
  const snaps = Object.fromEntries(REPORT_PERIODS.map((id) => [id, snapshot(data, now, id)])) as Record<PeriodId, Snapshot>;
  const main = snapshot(data, now, focus);
  const config = data.config ?? { targets: [], annotations: [], thresholds: { minEvents: 20, minChange: 10, minImpressions: 30 } };
  const list: Insight[] = observe({ snap: main, search, config, deviceCounted, targets });
  const gsc = search && search.connected ? search : null;
  const L: string[] = [];
  const h = (t: string) => L.push('', `## ${t}`, '');
  const p = (...t: string[]) => L.push(...t);

  /* Totals for every period, then comparisons for the dashboard's period and 7 and 30 days. */
  const comparePeriods = [...new Set<PeriodId>([focus === 'all' ? 'd30' : focus, 'd7', 'd30'])];
  const periodTable = (rows: [string, string[]][]) => {
    const totals = table(['Measure', ...REPORT_PERIODS.map((id) => snaps[id].p.label)], rows.map(([label, names]) => [label, ...REPORT_PERIODS.map((id) => fmt(snaps[id].S(names)))]));
    const compare = table(['Measure', 'Period', 'Now', 'Before', 'Change', 'Note'], rows.flatMap(([label, names]) => comparePeriods.map((id) => {
      const k = snaps[id].cmp(names);
      const comparable = k.now !== null && k.before !== null;
      return [label, snaps[id].p.label, fmt(k.now), comparable ? fmt(k.before) : '–', comparable ? k.change.text : 'not comparable', k.caveat ?? ''];
    })));
    return `${totals}\n\nCompared with the period before:\n${compare}`;
  };

  /* 1. Header */
  p('# Keyring growth report');
  p('');
  p(`Generated ${now.toISOString().replace('T', ' ').slice(0, 19)} UTC (UK time is UTC in winter, UTC+1 in summer).`);
  p(`Dashboard period when exported: ${snaps[focus]?.p.label ?? main.p.label}. Event list version ${DEFS_VERSION}.`);
  p('');
  p('Keyring counts anonymous daily totals of named actions only: no cookies, no visitor, device or session identifiers, no IP addresses, no page addresses, no referrer addresses and nothing anyone typed. Counts are separate totals and cannot be linked to each other, so ratios in this report are ratios of totals, not conversion rates of the same people.');
  p('');
  p(`This report is meant for review by an analyst. Please base recommendations on the raw tables, and treat anything marked "small sample" as a hint.`);

  /* 2. Periods and completeness */
  h('1. Reporting periods and data completeness');
  p(`- Counting began: ${c.start} (first stored day; totals are kept for 400 days).`);
  p(`- Version ${DEFS_VERSION} measurements began: ${data.versions?.[String(DEFS_VERSION)] ?? 'not yet (the updated site has not sent any yet)'}.`);
  p(`- ${PERIOD_NOTES.utc}`, `- ${PERIOD_NOTES.complete}`, `- ${PERIOD_NOTES.today}`, `- ${PERIOD_NOTES.last24h}`);
  p('- A "*" after a change means the comparison needs care (partial day, or a measure that only started part-way through). "not measured" is different from 0.');
  p('');
  p(table(['Period', 'Days', 'Previous', 'Measured share', 'Notes'], PERIOD_IDS.map((id) => {
    const per = id === 'last24h' ? period('last24h', now, c.start) : snaps[id]!.p;
    return [per.label, per.unavailable ? '–' : `${per.from} to ${per.to}`, per.prevFrom ? `${per.prevFrom} to ${per.prevTo}` : '–', per.unavailable ? '–' : `${Math.round(per.coverage * 100)}%`, per.unavailable ? 'Not available with daily totals' : per.partial ? 'Includes today (partial)' : per.prevCoverage < 1 && per.prevFrom ? 'Earlier period partly before counting began' : ''];
  })));

  /* 3. Definitions and limits */
  h('2. Measurement definitions and limitations');
  p('- **Outside visit**: a page load that arrived from another site, a link, an app or a bookmark (not from another Keyring page), counted once. Reloads and back/forward are not counted. Group links (/g/…) never count arrivals.');
  p('- **Source**: the kind of site from a fixed list, read from the referrer host or a utm_source tag. The address itself is never sent. No referrer at all is "Direct or unknown": it is never assumed to be a returning visitor.');
  p('- **Public page views**: homepage, Split landing/create screen, QR page and guide views. The privacy page and 404 are not counted.');
  p('- **Not counted at all**: browsers with Global Privacy Control or Do Not Track, automated browsers and crawlers, and browsers where the owner switched counting off. These counts are therefore a floor, not a census.');
  p(`- **Owner exclusion** works per browser (local storage) and sends a header so server-side counts skip it too. It does not cover other browsers, private windows, or cleared storage, and it cannot exclude other people's phones in the owner's groups. This device was ${deviceCounted ? '**counted**' : 'not counted'} when the report was made.`);
  p('- **Server-side events** (groups created, opened, ended, missing; save conflicts; too large; rate limited) are counted by the Worker when the action succeeds or fails, not by the browser.');
  p('- **Ratios** compare separate totals. One person can produce many views or none of the actions; nothing links them.');

  /* 4. Scorecard */
  h('3. Executive scorecard');
  p(periodTable([
    ['Outside visits', SETS.arrived],
    ['Public page views', SETS.pageViews],
    ['From search engines', SETS.search],
    ['From AI assistants', SETS.ai],
    ...PRODUCTS.map((pr): [string, string[]] => [`${pr.name}: ${pr.primary.label.toLowerCase()}`, pr.primary.events]),
    ['Split: join events', SETS.joins],
    ['Split: costs added', SETS.costs],
    ['"I want this" taps', SETS.wants],
  ]));
  if (gsc) {
    p('');
    p('Search Console (Google\'s Pacific-time days, ending about two days ago):');
    p(table(['Window', 'Dates', 'Impressions', 'Before', 'Clicks', 'Before', 'CTR', 'Avg position', 'Before'], ([['7 days', gsc.week], ['28 days', gsc], ['90 days', gsc.quarter]] as const).map(([l, w]) => [l, `${w.from} to ${w.to}`, w.totals.impressions, w.prevTotals.impressions, w.totals.clicks, w.prevTotals.clicks, pct1(w.totals.ctr), pos(w.totals.position), pos(w.prevTotals.position)])));
  }

  /* 5. Daily and weekly */
  h('4. Daily and weekly traffic history');
  const days = dayList(c.start, c.today);
  const visits = c.series(SETS.arrived, days);
  const avg = rolling7(visits);
  const pk = peaks((d) => c.at(SETS.arrived, d), c.start, c.today);
  p(`Highest day for outside visits: ${pk.bestDay ? `${pk.bestDay.day} (${fmt(pk.bestDay.n)})` : 'none yet'}. Highest complete week: ${pk.bestWeek ? `w/c ${pk.bestWeek.start} (${fmt(pk.bestWeek.total)})` : 'no complete week yet'}.`);
  p('');
  p('Daily (UTC; today is partial):');
  p(table(['Day', 'Outside visits', '7-day average', 'Page views', 'Search', 'AI', 'Groups created', 'QR exports', 'Note'], days.map((d, i) => [
    d, visits[i]!, avg[i] === null ? '–' : avg[i]!.toFixed(1), c.at(SETS.pageViews, d), c.at(SETS.search, d), c.at(SETS.ai, d), c.at(['group_created'], d), c.at(SETS.qrExports, d),
    [d === c.today ? 'partial' : '', ...(config.annotations.filter((a) => a.date === d).map((a) => `[${a.kind}] ${a.text}`))].filter(Boolean).join('; '),
  ])));
  p('');
  p('Weekly (Monday to Sunday) and monthly totals. Partial = still being counted or began before counting did:');
  const wk = (names: string[]) => weeks((d) => c.at(names, d), c.start, c.today);
  const wv = wk(SETS.arrived), wp = wk(SETS.pageViews), wg = wk(['group_created']), wq = wk(SETS.qrExports);
  p(table(['Week', 'Outside visits', 'Page views', 'Groups created', 'QR exports', 'Complete?'], wv.map((w, i) => [w.label, w.total, wp[i]!.total, wg[i]!.total, wq[i]!.total, w.partial ? `partial (${w.measuredDays}/7 days)` : 'yes'])));
  p('');
  const mv = months((d) => c.at(SETS.arrived, d), c.start, c.today);
  const mp = months((d) => c.at(SETS.pageViews, d), c.start, c.today);
  p(table(['Month', 'Outside visits', 'Page views', 'Complete?'], mv.map((m, i) => [m.label, m.total, mp[i]!.total, m.partial ? `partial (${m.measuredDays}/${m.days} days)` : 'yes'])));

  /* 6. Sources */
  h('5. Traffic sources');
  const sp = snaps[focus === 'all' ? 'd30' : focus] ?? snaps.d30;
  const outside = sp.S(SETS.arrived) ?? 0;
  p(`Period: ${sp.p.label} (${sp.p.from} to ${sp.p.to}), compared with ${sp.p.prevFrom ?? '–'} to ${sp.p.prevTo ?? '–'}.`);
  p('');
  p(table(['Kind', 'Visits', 'Before', 'Change', 'Share of visits'], (Object.keys(SOURCE_KINDS) as SourceKind[]).map((k) => {
    const names = SOURCE_KINDS[k].map((s) => `arrived:${s}`);
    const x = sp.cmp(names);
    return [KIND_LABELS[k], fmt(x.now), x.before === null ? '–' : fmt(x.before), x.change.text, share(x.now ?? 0, outside)];
  })));
  p('');
  p(table(['Source', 'Kind', 'Visits', 'Before', 'Change', 'Share'], (VARIANTS.arrived as readonly string[]).map((s) => ({ s, x: sp.cmp([`arrived:${s}`]) })).filter(({ x }) => x.now || x.before).sort((a, b) => (b.x.now ?? 0) - (a.x.now ?? 0)).map(({ s, x }) => [SOURCE_LABELS[s] ?? s, Object.entries(SOURCE_KINDS).find(([, v]) => (v as readonly string[]).includes(s))?.[0] ?? '', fmt(x.now), x.before === null ? '–' : fmt(x.before), x.change.text, share(x.now ?? 0, outside)]), '_No outside visits in this period._'));
  p('');
  p(`Campaigns (utm_campaign, allowlisted labels only: ${CAMPAIGNS.join(', ')}; anything else is "other"):`);
  p(table(['Campaign', 'Visits', 'Before'], (VARIANTS.campaign as readonly string[]).map((x) => ({ x, k: sp.cmp([`campaign:${x}`]) })).filter(({ k }) => k.now || k.before).map(({ x, k }) => [x, fmt(k.now), k.before === null ? '–' : fmt(k.before)]), c.sinceOf('campaign:other') ? '_No campaign visits in this period._' : '_Not measured yet._'));

  /* 7. Source × landing */
  h('6. Source by landing page');
  p('Visits from outside by kind of source and first page. Bounded: kinds and pages come from fixed lists. Older totals by first page alone are included for continuity.');
  p('');
  const kinds = Object.keys(SOURCE_KINDS) as SourceKind[];
  const pages = Object.keys(PAGES);
  if (c.sinceOf('arrived_to:direct.home')) {
    p(table(['First page', ...kinds.map((k) => KIND_LABELS[k]), 'Total'], pages.map((pg) => {
      const vals = kinds.map((k) => sp.S([`arrived_to:${k}.${pg}`]) ?? 0);
      return [`${pageTitle(pg)} (${pageLabel(pg)})`, ...vals, vals.reduce((a, b) => a + b, 0)];
    }).filter((r) => (r[r.length - 1] as number) > 0), '_No landings in this period._'));
  } else p('_Source by page: not measured yet (begins with event list version 2)._');
  p('');
  p(table(['First page', 'Path', 'Visits from outside', 'Of which from search or AI', 'Before'], pages.map((pg) => ({ pg, k: sp.cmp([`landed:${pg}`]), s: sp.S([`search_landing:${pg}`]) })).filter(({ k }) => k.now || k.before).sort((a, b) => (b.k.now ?? 0) - (a.k.now ?? 0)).map(({ pg, k, s }) => [pageTitle(pg), pageLabel(pg), fmt(k.now), fmt(s), k.before === null ? '–' : fmt(k.before)])));

  /* 8–9. Search Console */
  h('7. Google Search Console performance');
  if (!search) p('Could not be loaded when this report was made.');
  else if (!search.connected) p(`Not connected (${search.reason}${search.detail ? `: ${search.detail}` : ''}).`);
  else {
    const g = search;
    p(`Property ${g.site}. Main window 28 days, ${g.from} to ${g.to}, against ${g.prevFrom} to ${g.prevTo}. Fetched ${g.fetchedAt.slice(0, 16).replace('T', ' ')} UTC. First provisional day: ${g.firstIncompleteDate ?? 'not stated by Google'}.`);
    p('');
    for (const n of SEARCH_NOTES) p(`- ${n}`);
    p('');
    p('Daily (Pacific-time days):');
    p(table(['Day', 'Impressions', 'Clicks', 'CTR', 'Avg position', 'Note'], g.daily.filter((d) => d.date >= addDays(g.to, -55)).map((d) => [d.date, d.impressions, d.clicks, pct1(d.ctr), pos(d.position), g.firstIncompleteDate && d.date >= g.firstIncompleteDate ? 'provisional' : ''])));
    p('');
    const gw = weeks((d) => g.daily.find((x) => x.date === d)?.impressions ?? 0, g.daily[0]?.date ?? g.from, g.to);
    const gwc = weeks((d) => g.daily.find((x) => x.date === d)?.clicks ?? 0, g.daily[0]?.date ?? g.from, g.to);
    p('Weekly (Monday to Sunday):');
    p(table(['Week', 'Impressions', 'Clicks', 'Complete?'], gw.slice(-13).map((w) => [w.label, w.total, gwc.find((x) => x.start === w.start)!.total, w.partial ? 'partial' : 'yes'])));
    p('');
    p('Countries and devices (28 days):');
    p(table(['Country', 'Impressions', 'Clicks', 'CTR', 'Avg position'], g.countries.map((x) => [x.country.toUpperCase(), x.impressions, x.clicks, pct1(x.ctr), pos(x.position)])));
    p('');
    p(table(['Device', 'Impressions', 'Clicks', 'CTR', 'Avg position'], g.devices.map((x) => [x.device.toLowerCase(), x.impressions, x.clicks, pct1(x.ctr), pos(x.position)])));
    p('');
    p('Index status of public pages (read-only URL Inspection; never submits or requests indexing):');
    if (index && index.connected) p(table(['Page', 'Verdict', 'Coverage', 'Google-selected canonical', 'Last crawl'], index.rows.map((r) => [r.path, r.verdict, r.coverage, r.googleCanonical ? shortUrl(r.googleCanonical) : '–', r.lastCrawl?.slice(0, 10) ?? '–'])));
    else p('_Not available in this report._');
    p('');
    p('**Search Console clicks vs our Google-attributed visits.** These measure different things and are not expected to match:');
    const r = reconcile(c, g);
    p(`For settled days ${r.from} to ${r.to}: Search Console clicks ${fmt(r.gsc)}; our visits from Google ${fmt(r.ours)}.`);
    p('');
    p(table(['Day', 'Search Console clicks (PT)', 'Our Google visits (UTC)'], r.rows.map((x) => [x.date, x.gscClicks, x.ours])));
    p('');
    for (const n of DISCREPANCY_REASONS) p(`- ${n}`);
  }

  h('8. Disclosed queries and page-level performance');
  if (gsc) {
    const f = findings(gsc, config.thresholds.minImpressions);
    p(`Thresholds: a query needs ${config.thresholds.minImpressions}+ impressions to be called out as an opportunity. Brand: "${BRAND_LABELS.branded}" only when the search names keyring.site; a search with "keyring" but no clear sign it means this site is "${BRAND_LABELS.ambiguous}".`);
    p('');
    p(table(['Brand', 'Queries', 'Impressions', 'Clicks'], (Object.keys(f.brand) as (keyof typeof f.brand)[]).map((b) => [BRAND_LABELS[b], f.brand[b].queries, f.brand[b].impressions, f.brand[b].clicks])));
    p('');
    p('All disclosed searches (search alone, 28 days):');
    p(table(['Search', 'Brand', 'Impressions', 'Before', 'Clicks', 'Before', 'CTR', 'Position', 'Before'], [...gsc.queryTotals].sort((a, b) => b.impressions - a.impressions).slice(0, 150).map((q) => [q.query, brandOf(q.query), q.impressions, q.prevImpressions, q.clicks, q.prevClicks, pct1(q.ctr), pos(q.position), q.prevPosition === null ? 'new' : pos(q.prevPosition)])));
    p('');
    p('Search to page (the page Google showed for each search, 28 days):');
    p(table(['Search', 'Page', 'Impressions', 'Clicks', 'CTR', 'Position', 'Before'], [...gsc.queries].sort((a, b) => b.impressions - a.impressions).slice(0, 150).map((q) => [q.query, shortUrl(q.page), q.impressions, q.clicks, pct1(q.ctr), pos(q.position), q.prevPosition === null ? 'new' : pos(q.prevPosition)])));
    p('');
    p('Newly appearing searches (impressions now, none in the previous 28 days):');
    p(table(['Search', 'Impressions', 'Clicks', 'Position'], f.newQueries.slice(0, 40).map((q) => [q.query, q.impressions, q.clicks, pos(q.position)])));
    p('');
    p('Searches gaining impressions:');
    p(table(['Search', 'Impressions', 'Before', 'Change'], f.gaining.slice(0, 30).map((q) => [q.query, q.impressions, q.prevImpressions, `+${q.impressions - q.prevImpressions}`])));
    p('');
    p('Searches losing impressions (including ones with none now):');
    p(table(['Search', 'Impressions', 'Before', 'Change'], f.losing.slice(0, 30).map((q) => [q.query, q.impressions, q.prevImpressions, `${q.impressions - q.prevImpressions}`])));
    p('');
    p('Searches with impressions but no clicks:');
    p(table(['Search', 'Impressions', 'Position'], f.noClicks.slice(0, 40).map((q) => [q.query, q.impressions, pos(q.position)])));
    p('');
    p(`Positions 5 to 20 with ${config.thresholds.minImpressions}+ impressions (possible opportunities):`);
    p(table(['Search', 'Page', 'Impressions', 'Clicks', 'Position'], f.nearly.slice(0, 30).map((q) => [q.query, shortUrl(q.page), q.impressions, q.clicks, pos(q.position)])));
    p('');
    p('Pages:');
    p(table(['Page', 'Impressions', 'Before', 'Clicks', 'Before', 'CTR', 'Position', 'Before'], [...gsc.pages].sort((a, b) => b.impressions - a.impressions).map((x) => [shortUrl(x.page), x.impressions, x.prevImpressions, x.clicks, x.prevClicks, pct1(x.ctr), pos(x.position), pos(x.prevPosition)])));
    p('');
    p(`Public pages with no recorded impressions in 28 days: ${f.pagesWithout.length ? f.pagesWithout.join(', ') : 'none'}.`);
  } else p('_Search Console not connected._');

  /* 10. Discovery */
  h('9. Homepage and product discovery');
  p(periodTable([
    ['Homepage views', ['home_view']],
    ...TOOLS.filter((t) => t.status === 'live').map((t): [string, string[]] => [`${t.name} opened from a homepage tag or guide button (since v1)`, [`tool_open:${t.id}`]]),
    ['Feedback form opened', ['feedback_click']],
    ['"Suggest a tool" opened', ['suggest_click']],
    ['Homepage searches with no result', ['home_search_miss']],
  ]));
  p('');
  p('Links to tools by where they were clicked (version 2):');
  const live = TOOLS.filter((t) => t.status === 'live');
  p(c.sinceOf('tool_from:split.header') ? table(['Placement', ...live.map((t) => t.name)], PLACEMENTS.map((pl) => [PLACEMENT_LABELS[pl], ...live.map((t) => fmt(sp.S([`tool_from:${t.id}.${pl}`])))])) : '_Not measured yet._');
  p('');
  const hv = sp.S(['home_view']) ?? 0;
  p(`Aggregate event ratios (${sp.p.label}), not individual conversion rates: ${live.map((t) => `${t.name} tag clicks per homepage view ${hv ? ((sp.S([`tool_from:${t.id}.home-tag`]) ?? sp.S([`tool_open:${t.id}`]) ?? 0) / hv).toFixed(2) : '–'}`).join('; ')}.`);
  p('- The homepage has had no search box since 7 December 2026, so "searches with no result" only has older data. Raw search text was never recorded.');
  p('- Product share actions (sharing Keyring itself, not a group) are not available: the site has no such button.');
  p('');
  p('Guide views:');
  p(table(['Guide', 'Views', 'Before'], (VARIANTS.guide_view as readonly string[]).map((g) => ({ g, k: sp.cmp([`guide_view:${g}`]) })).sort((a, b) => (b.k.now ?? 0) - (a.k.now ?? 0)).map(({ g, k }) => [pageTitle(g), fmt(k.now), k.before === null ? '–' : fmt(k.before)])));

  /* 11. Products */
  h('10. Per-product activation and meaningful usage');
  for (const pr of PRODUCTS) {
    p(`### ${pr.name} (${pr.page})`);
    p('');
    p(periodTable([
      ['Page views', pr.views],
      [`${pr.primary.label} (primary)`, pr.primary.events],
      ...pr.secondary.map((a): [string, string[]] => [a.label, a.events]),
    ]));
    p('');
    const notes = [pr.primary, ...pr.secondary].filter((a) => a.note);
    for (const a of notes) p(`- ${a.label}: ${a.note}`);
    if (pr.demo.length) p(`- Demo events (excluded from the above): ${pr.demo.join(', ')}.`);
    p('');
  }
  p('Split extras (period above):');
  p(table(['Measure', 'Count'], [
    ...(VARIANTS.group_size as readonly string[]).map((v): [string, string] => [`People in a new group: ${v}`, fmt(sp.S([`group_size:${v}`]))]),
    ...(VARIANTS.open_age as readonly string[]).map((v): [string, string] => [`Group reopened, age ${v}`, fmt(sp.S([`open_age:${v}`]))]),
    ['Costs added with quick add', fmt(sp.S(['cost_added_quick']))],
    ['Costs added with the form', fmt(sp.S(['cost_added_form']))],
  ]));
  p('');
  p('QR codes by type (period above):');
  p(table(['Type', 'Chosen', 'Page loads that made one', 'Downloads by type (since v1)'], (VARIANTS.qr_mode as readonly string[]).map((k) => [k, fmt(sp.S([`qr_mode:${k}`])), fmt(sp.S([`qr_made:${k}`])), fmt(sp.S([`qr_kind:${k}`]))])));
  p('');
  p('"Chosen" counts switching type; Link is the default, so it is chosen less often than it is used.');

  /* 12. Sharing */
  h('11. Sharing and distribution');
  p(periodTable([
    ['Invite sheet opened', ['invite_opened']],
    ['Share sheet opened', ['invite_shared']],
    ['Share sheet completed', ['invite_share_done']],
    ['Group link copied', ['invite_copied']],
    ['Reminder sent or copied', ['remind_sent']],
    ['Wrap-up copied', ['wrapup_copied']],
    ['Group link opens (server)', ['group_opened']],
    ['Join screen views', ['join_view']],
    ['Join events', SETS.joins],
  ]));
  p('');
  p('A completed share sheet means the phone reported a share; it cannot tell us the message was sent or read. Copying the link is counted only after it reached the clipboard.');

  /* 13. Upcoming */
  h('12. Upcoming product interest');
  const exposure = sp.S(['next_seen']);
  const totalWant = sp.S(SETS.wants) ?? 0;
  p(`"Coming next" list seen (once per page load when on screen): ${fmt(exposure)}. Taps are not unique people, customers or validated demand: one person can tap several tools, and nobody is identified.`);
  p('');
  p(table(['Tool', `Taps (${sp.p.label})`, 'Before', 'Change', 'Share of taps', 'Taps per list view', '7 days', '30 days', 'Since counting began'], (VARIANTS.tool_want as readonly string[]).map((t) => {
    const k = sp.cmp([`tool_want:${t}`]);
    return [toolName(t), fmt(k.now), k.before === null ? '–' : fmt(k.before), k.change.text, share(k.now ?? 0, totalWant), exposure ? ((k.now ?? 0) / exposure).toFixed(2) : '–', fmt(snaps.d7.S([`tool_want:${t}`])), fmt(snaps.d30.S([`tool_want:${t}`])), fmt(snaps.all.S([`tool_want:${t}`]))];
  })));
  p('');
  p('Weekly taps:');
  const wantWeeks = weeks((d) => c.at(SETS.wants, d), c.start, c.today);
  p(table(['Week', 'All taps', ...(VARIANTS.tool_want as readonly string[]).map(toolName)], wantWeeks.map((w) => [w.label + (w.partial ? ' (partial)' : ''), w.total, ...(VARIANTS.tool_want as readonly string[]).map((t) => c.sum([`tool_want:${t}`], w.start < c.start ? c.start : w.start, w.end > c.today ? c.today : w.end))])));

  /* 14. Reliability */
  h('13. Product reliability and error categories');
  p(periodTable(PRODUCTS.flatMap((pr) => pr.errors.flatMap((e): [string, string[]][] => [[`${pr.name}: ${e.label}`, e.events], ...(e.events.length > 1 ? e.events.map((n): [string, string[]] => [`  ${eventLabel(n)}`, [n]]) : [])]))));
  p('');
  p('- Error categories are fixed names. No error message, group content or address is ever sent.');
  p('- "Group not created: no-name / no-you / no-others" are form validation prompts, not technical faults. "network" is a failed save to the server.');
  p('- create_error is kept as the running total of all four reasons for continuity with older data.');

  /* 15. Targets */
  h('14. Growth targets and progress');
  if (!targets.length) p('_No targets set. Targets live in the private STATS_CONFIG setting (see docs/stats.md)._');
  else {
    p('Working targets, not forecasts. "Straight-line pace" is where a constant rate would be by now, for context only.');
    p('');
    p(table(['Target', 'Metric', 'Window', 'Baseline', 'Current', 'Target', 'Remaining', 'Progress', 'Straight-line pace', 'Status', 'Notes'], targets.map((t) => [
      t.label, TARGET_METRICS[t.target.metric], `${t.target.from} to ${t.target.to}`, t.target.baseline === undefined ? '–' : `${fmt(t.target.baseline)}${t.target.baselineDate ? ` (${t.target.baselineDate})` : ''}`,
      fmt(t.current), fmt(t.target.target), fmt(t.remaining), t.progress === null ? '–' : `${t.progress.toFixed(0)}%`, t.linearPace === null ? '–' : fmt(t.linearPace), t.status, t.note,
    ])));
  }

  /* 16. Annotations */
  h('15. Dated notes (annotations)');
  p('Context only: a note on a date does not mean it caused what followed.');
  p('');
  p(table(['Date', 'Kind', 'Note'], config.annotations.map((a) => [a.date, a.kind, a.text]), '_No notes set._'));
  if (data.configWarnings?.length) { p(''); p(`Settings warnings: ${data.configWarnings.join(' ')}`); }

  /* 17. Observations */
  h('16. Automated observations');
  p(`Based on ${main.p.label.toLowerCase()} (${main.p.from} to ${main.p.to}). Thresholds: ratios need ${config.thresholds.minEvents}+ events; changes need ${config.thresholds.minChange}+ in the earlier period; search opportunities need ${config.thresholds.minImpressions}+ impressions.`);
  p('');
  p(list.length ? list.map((i) => `- **${LEVEL_TEXT[i.level]}${i.small ? ', small sample' : ''}:** ${i.title}. ${i.detail}`).join('\n') : '- Nothing stands out.');

  /* 18. Unavailable */
  h('17. Missing or unavailable measurements');
  p(table(['Measurement', 'Status', 'Why'], [
    ['Last 24 hours (rolling)', 'Unavailable', 'Counts are daily totals. Hourly buckets were considered and left out: at current volumes an hourly count could reveal when a specific person used the site.'],
    ['Unique visitors, sessions, returning visitors', 'Unavailable by design', 'Would need an identifier or cookie.'],
    ['Individual journeys, funnels, drop-off', 'Unavailable by design', 'Totals can\'t be linked to each other.'],
    ['Full referrer URLs, search terms from our side', 'Unavailable by design', 'Only the kind of site is kept. Search terms come from Search Console only.'],
    ['Groups returning (across phones)', 'Partly', 'group_opened counts opens from any phone; return_visit only the same phone. No group identifier is sent.'],
    ['Links actually sent', 'Unavailable', 'A share sheet can report a share, not delivery.'],
    ['QR code scans', 'Unavailable by design', 'Codes are static; scans never touch Keyring.'],
    ['Homepage search', 'Retired', 'The homepage search box was removed on 7 December 2026.'],
    ['Product share actions', 'Not built', 'No share-Keyring button exists.'],
    ['Encryption failures while saving', 'Not separately counted', 'Shown as save errors; decryption failures on open are counted as "wrong key".'],
    ...Object.entries(ADDED_IN).flatMap(([v, names]) => (data.versions?.[v] ? [] : [[`Version ${v} events (${names.join(', ')})`, 'Not measured yet', 'They start the first day the updated site sends them.'] as [string, string, string]])),
  ]));

  /* 19. Definitions */
  h('18. Event definitions and measurement start dates');
  p(`Every event the site can send. The server rejects any other name. "Measured since" is the first day the event could have been counted (not the first day it happened).`);
  p('');
  p(table(['Event', 'What it counts', 'Measured since', `Total (${snaps.all.p.label.toLowerCase()})`], ALL_EVENTS.map((n) => [`\`${n}\``, eventLabel(n), c.sinceOf(n) ?? 'not yet', fmt(snaps.all.S([n]))])));
  p('');
  p('Definition changes:');
  p(table(['Version', 'Event', 'Change', 'From'], DEFINITION_CHANGES.map((d) => [d.version, d.event, d.change, data.versions?.[String(d.version)] ?? 'not yet live'])));
  p('');
  p('Product analytics registry (src/analytics/products.ts):');
  p(table(['Product', 'Page', 'View events', 'Primary action', 'Error events'], PRODUCTS.map((pr) => [pr.name, pr.page, pr.views.join(', '), `${pr.primary.label}: ${pr.primary.events.join(', ')}`, pr.errors.flatMap((e) => e.events).join(', ')])));

  /* Pages */
  h('19. Site pages and tools');
  p(Object.entries(PAGES).map(([id, path]) => `- ${path}: ${pageTitle(id)}`).join('\n'));
  p('');
  p(`Live tools: ${TOOLS.filter((t) => t.status === 'live').map((t) => t.name).join(', ')}. Coming soon: ${TOOLS.filter((t) => t.status !== 'live').map((t) => t.name).join(', ')}.`);
  p('');
  return L.join('\n');
}

/* ---------- structured exports ---------- */

/** Raw daily counts as CSV: one row per day, one column per event that has any count. */
export function countsCsv(data: Data, now = new Date()): string {
  const c = counter(data, now);
  const names = ALL_EVENTS.filter((n) => data.counts[n]);
  const days = dayList(c.start, c.today);
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [['day', ...names].map(esc).join(','), ...days.map((d) => [d, ...names.map((n) => String(data.counts[n]?.[d] ?? 0))].join(','))].join('\n') + '\n';
}

/** Everything as JSON, for re-analysis. */
export function exportJson(input: ReportInput): string {
  const now = input.now ?? new Date();
  const c = counter(input.data, now);
  return JSON.stringify({
    generatedAt: now.toISOString(),
    timezone: 'UTC (our counts); America/Los_Angeles days (Search Console)',
    measuredFrom: c.start,
    defsVersion: DEFS_VERSION,
    versions: input.data.versions ?? {},
    eventsMeasuredSince: Object.fromEntries(ALL_EVENTS.map((n) => [n, c.sinceOf(n)])),
    eventLabels: Object.fromEntries(ALL_EVENTS.map((n) => [n, eventLabel(n)])),
    counts: input.data.counts,
    targets: input.targets,
    annotations: input.data.config?.annotations ?? [],
    searchConsole: input.search,
    indexStatus: input.index,
  }, null, 2);
}

export { EVENTS };
