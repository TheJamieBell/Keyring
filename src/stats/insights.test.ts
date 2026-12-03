import { describe, expect, it } from 'vitest';
import { insights, measures, report, type Data, type SearchReport } from './insights';

const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from + 'T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10));
const D = days('2026-11-04', 60);

function data(counts: Record<string, number>, onDay = D[59]!): Data {
  return { days: D, from: D[0]!, to: D[59]!, counts: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, { [onDay]: v }])) };
}

const gsc = (over: Partial<SearchReport> = {}): SearchReport => ({
  connected: true,
  site: 'sc-domain:keyring.site',
  from: '2026-11-05', to: '2026-12-02', prevFrom: '2026-10-08', prevTo: '2026-11-04',
  totals: { clicks: 3, impressions: 300, ctr: 0.01, position: 14 },
  prevTotals: { clicks: 0, impressions: 100, ctr: 0, position: 30 },
  daily: [],
  queries: [
    { query: 'free qr code generator no sign up', page: 'https://keyring.site/qr', clicks: 0, impressions: 80, ctr: 0, position: 11.2, prevPosition: 25, prevImpressions: 10 },
    { query: 'keyring split', page: 'https://keyring.site/split', clicks: 0, impressions: 40, ctr: 0, position: 2.1, prevPosition: 2, prevImpressions: 30 },
  ],
  pages: [{ page: 'https://keyring.site/qr', clicks: 1, impressions: 200, ctr: 0.005, position: 12, prevImpressions: 50 }],
  countries: [{ country: 'gbr', clicks: 2, impressions: 200 }],
  devices: [{ device: 'MOBILE', clicks: 2, impressions: 150 }],
  fetchedAt: '2026-12-03T10:00:00Z',
  ...over,
});

describe('what to look at', () => {
  it('asks to connect Search Console when it is not set up, and flags a counted device', () => {
    const list = insights(measures(data({}), 30), { connected: false, reason: 'not_set' }, true);
    expect(list[0]!.title).toBe('Connect Google Search Console');
    expect(list.some((i) => i.title === 'This device is still counted')).toBe(true);
  });

  it('finds near-page-one searches, unclicked page-one searches, climbers and missing pages', () => {
    const list = insights(measures(data({ 'arrived:google': 4, 'arrived:direct': 2 }), 30), gsc(), false);
    const titles = list.map((i) => i.title).join('\n');
    expect(titles).toContain('Nearly on page one for "free qr code generator no sign up" (position 11.2)');
    expect(titles).toContain('On page one for "keyring split" but rarely clicked');
    expect(titles).toContain('Climbing for "free qr code generator no sign up": 25.0 to 11.2');
    expect(titles).toContain('no Google impressions in 28 days');
    expect(titles).toContain('4 visits from search engines (67% of visits)');
    // Things to do come first.
    expect(list[0]!.level).toBe('act');
  });

  it('flags a Split start screen that loses people, but not on tiny numbers', () => {
    expect(insights(measures(data({ split_create_view: 20, group_created: 2 }), 30), gsc(), false).some((i) => i.title.startsWith('Most people who open Split'))).toBe(true);
    expect(insights(measures(data({ split_create_view: 3, group_created: 0 }), 30), gsc(), false).some((i) => i.title.startsWith('Most people who open Split'))).toBe(false);
  });
});

describe('report for Claude', () => {
  it('includes traffic, landing pages, Search Console queries and the site pages, as plain text', () => {
    const m = measures(data({ 'arrived:google': 4, 'landed:qr': 4, 'search_landing:qr': 4, group_created: 1 }), 30);
    const text = report(m, 30, gsc(), insights(m, gsc(), false), false, new Date('2026-12-03T12:00:00Z'));
    expect(text).toContain('# Keyring stats report');
    expect(text).toContain('| Google | search | 4 | 0 |');
    expect(text).toContain('| QR codes | /qr | 4 | 4 | 0 |');
    expect(text).toContain('| free qr code generator no sign up | /qr | 80 | 0 | 0.0% | 11.2 | 25.0 |');
    expect(text).toContain('- /guides/split-holiday-costs:');
    expect(text).not.toMatch(/undefined|NaN/);
  });

  it('still works with no Search Console and no data', () => {
    const m = measures(data({}), 7);
    const text = report(m, 7, { connected: false, reason: 'not_set' }, [], true);
    expect(text).toContain('Not connected (not_set)');
    expect(text).not.toMatch(/undefined|NaN/);
  });
});
