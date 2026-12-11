/**
 * Clearly fake numbers for tests and for the example report in docs/. Never imported by the
 * stats page itself. Deterministic, so tests and the example don't change between runs.
 */
import type { StatsConfig } from './config';
import type { Data } from './metrics';
import { dayList } from './periods';
import type { IndexReport, SearchReport } from './search';

/** A tiny fixed random sequence. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

/** Illustrative targets, not Keyring's real ones (those live only in the STATS_CONFIG secret). */
export const TEST_CONFIG: StatsConfig = {
  targets: [
    { metric: 'outside_visits', label: 'December: outside visits', target: 400, from: '2026-12-01', to: '2026-12-31' },
    { metric: 'gsc_impressions', label: 'December: Google impressions', target: 250, from: '2026-12-01', to: '2026-12-31' },
    { metric: 'gsc_clicks', label: 'December: Google clicks', target: 25, from: '2026-12-01', to: '2026-12-31' },
    { metric: 'split_groups', label: 'December: Split groups created', target: 15, from: '2026-12-01', to: '2026-12-31' },
    { metric: 'qr_exports', label: 'December: QR downloads or copies', target: 35, from: '2026-12-01', to: '2026-12-31' },
    { metric: 'group_joins', label: 'December: group join events', target: 12, from: '2026-12-01', to: '2026-12-31' },
  ],
  annotations: [
    { date: '2026-12-03', kind: 'seo', text: 'TEST: Split SEO title change' },
    { date: '2026-12-07', kind: 'change', text: 'TEST: site redesign' },
  ],
  thresholds: { minEvents: 20, minChange: 10, minImpressions: 30 },
};

/** Ten days of made-up counts, 2 Dec to 11 Dec 2026, with version 2 events from 5 Dec. */
export function testData(): Data {
  const r = rng(42);
  const days = dayList('2026-12-02', '2026-12-11');
  const counts: Data['counts'] = {};
  const put = (name: string, d: string, n: number) => {
    if (n > 0) (counts[name] ??= {})[d] = n;
  };
  for (const [i, d] of days.entries()) {
    const g = 1 + i * 0.25;
    const n = (base: number) => Math.round(base * g * (0.6 + r() * 0.8));
    const google = n(3), direct = n(4), reddit = i === 6 ? 9 : 0, chatgpt = n(0.4), ig = i >= 7 ? n(1.5) : 0;
    put('arrived:google', d, google);
    put('arrived:direct', d, direct);
    put('arrived:reddit', d, reddit);
    put('arrived:chatgpt', d, chatgpt);
    put('arrived:instagram', d, ig);
    put('landed:home', d, direct + reddit + ig);
    put('landed:qr', d, google);
    put('landed:split', d, chatgpt);
    put('search_landing:qr', d, google);
    put('search_landing:split', d, chatgpt);
    put('home_view', d, n(6));
    put('qr_view', d, n(5));
    put('split_create_view', d, n(3));
    put('guide_view:split-holiday-costs', d, n(1));
    put('tool_open:split', d, n(1.5));
    put('tool_open:qr', d, n(1.2));
    put('group_created', d, Math.round(r() * 1.6));
    put('join_view', d, n(1));
    put('join_picked', d, Math.round(r() * 1.4));
    put('cost_added_quick', d, n(1));
    put('qr_download:png', d, n(1));
    put('qr_kind:link', d, n(0.8));
    put('qr_copy', d, Math.round(r()));
    put('tool_want:pdf', d, Math.round(r() * 2));
    put('tool_want:cv', d, Math.round(r()));
    put('save_conflict', d, i === 4 ? 1 : 0);
    if (d >= '2026-12-05') {
      put('arrived_to:search.qr', d, google);
      put('arrived_to:direct.home', d, direct);
      put('arrived_to:community.home', d, reddit);
      put('arrived_to:ai.split', d, chatgpt);
      put('arrived_to:social.home', d, ig);
      put('campaign:instagram-intro', d, ig);
      put('tool_from:split.home-tag', d, n(1.2));
      put('tool_from:qr.header', d, n(0.6));
      put('qr_made:link', d, n(1.5));
      put('qr_mode:wifi', d, Math.round(r()));
      put('qr_checked:ok', d, n(1));
      put('create_start', d, n(1.5));
      put('invite_shared', d, Math.round(r() * 2));
      put('invite_share_done', d, Math.round(r()));
      put('next_seen', d, n(3));
      put('create_error', d, i === 8 ? 2 : 0);
      put('create_problem:no-others', d, i === 8 ? 2 : 0);
    }
  }
  return { days, counts, from: '2026-12-02', to: '2026-12-11', firstDay: '2026-12-02', versions: { '2': '2026-12-05' }, config: TEST_CONFIG, configWarnings: [] };
}

export function testSearch(): SearchReport {
  const daily = dayList('2026-11-15', '2026-12-10').map((date, i) => ({ date, impressions: 2 + Math.round(i * 0.7), clicks: i % 5 === 0 ? 1 : 0, ctr: 0, position: 18 - i * 0.2 }));
  const t = (clicks: number, impressions: number, position: number) => ({ clicks, impressions, ctr: impressions ? clicks / impressions : 0, position });
  return {
    connected: true,
    site: 'sc-domain:keyring.site',
    from: '2026-11-13', to: '2026-12-10', prevFrom: '2026-10-16', prevTo: '2026-11-12',
    totals: t(6, 310, 14.2), prevTotals: t(0, 40, 31),
    week: { from: '2026-12-04', to: '2026-12-10', prevFrom: '2026-11-27', prevTo: '2026-12-03', totals: t(3, 120, 12.5), prevTotals: t(1, 80, 15) },
    quarter: { from: '2026-09-12', to: '2026-12-10', prevFrom: '2026-06-14', prevTo: '2026-09-11', totals: t(6, 350, 15), prevTotals: t(0, 0, 0) },
    daily,
    firstIncompleteDate: '2026-12-09',
    queries: [
      { query: 'free qr code generator no sign up', page: 'https://keyring.site/qr', ...t(1, 80, 11.2), prevPosition: 25, prevImpressions: 10, prevClicks: 0 },
      { query: 'keyring.site', page: 'https://keyring.site/', ...t(3, 12, 1.1), prevPosition: null, prevImpressions: 0, prevClicks: 0 },
      { query: 'keyring split', page: 'https://keyring.site/split', ...t(0, 40, 2.1), prevPosition: 2, prevImpressions: 30, prevClicks: 0 },
      { query: 'split bills with housemates app', page: 'https://keyring.site/guides/split-bills-with-housemates', ...t(0, 35, 17.4), prevPosition: null, prevImpressions: 0, prevClicks: 0 },
    ],
    queryTotals: [
      { query: 'free qr code generator no sign up', ...t(1, 80, 11.2), prevImpressions: 10, prevClicks: 0, prevPosition: 25 },
      { query: 'keyring.site', ...t(3, 12, 1.1), prevImpressions: 0, prevClicks: 0, prevPosition: null },
      { query: 'keyring split', ...t(0, 40, 2.1), prevImpressions: 30, prevClicks: 0, prevPosition: 2 },
      { query: 'split bills with housemates app', ...t(0, 35, 17.4), prevImpressions: 0, prevClicks: 0, prevPosition: null },
      { query: 'qr code keyring', ...t(0, 9, 40), prevImpressions: 20, prevClicks: 0, prevPosition: 35 },
    ],
    lostQueries: [{ query: 'static qr code', prevImpressions: 6, prevClicks: 0 }],
    pages: [
      { page: 'https://keyring.site/qr', ...t(2, 200, 12), prevImpressions: 30, prevClicks: 0, prevPosition: 28 },
      { page: 'https://keyring.site/', ...t(3, 60, 4), prevImpressions: 10, prevClicks: 0, prevPosition: 9 },
      { page: 'https://keyring.site/split', ...t(1, 50, 9), prevImpressions: 0, prevClicks: 0, prevPosition: null },
    ],
    countries: [{ country: 'gbr', ...t(4, 200, 12) }, { country: 'usa', ...t(2, 90, 20) }],
    devices: [{ device: 'MOBILE', ...t(4, 180, 13) }, { device: 'DESKTOP', ...t(2, 130, 16) }],
    fetchedAt: '2026-12-11T09:00:00Z',
  };
}

export function testIndex(): IndexReport {
  return {
    connected: true,
    checkedAt: '2026-12-11T09:00:00Z',
    rows: [
      { path: '/', verdict: 'PASS', coverage: 'Submitted and indexed', googleCanonical: 'https://keyring.site/', userCanonical: 'https://keyring.site/', lastCrawl: '2026-12-09T03:00:00Z' },
      { path: '/privacy', verdict: 'NEUTRAL', coverage: 'Discovered - currently not indexed', googleCanonical: null, userCanonical: null, lastCrawl: null },
    ],
  };
}
