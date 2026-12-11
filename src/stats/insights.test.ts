import { describe, expect, it } from 'vitest';
import { ADDED_IN, DEFS_VERSION, EVENTS, VARIANTS, isEvent } from '../analytics/events';
import { PRODUCTS } from '../analytics/products';
import { DEFAULT_THRESHOLDS, EMPTY_CONFIG, parseConfig } from './config';
import { ALL_EVENTS, computeTargets, observe, reconcile, snapshot } from './insights';
import { counter, targetProgress, type Data } from './metrics';
import { countsCsv, exportJson, report } from './report';
import { brandOf, findings } from './search';
import { TEST_CONFIG, testData, testIndex, testSearch } from './test-data';

const NOW = new Date('2026-12-11T15:00:00Z');
const data = (counts: Record<string, Record<string, number>>, extra: Partial<Data> = {}): Data => ({ days: [], counts, from: '2026-12-02', to: '2026-12-11', firstDay: '2026-12-02', ...extra });

describe('measured vs zero', () => {
  it('an event added in a later version is "not measured" before its version arrived, not zero', () => {
    const c = counter(data({ 'qr_made:link': { '2026-12-10': 2 } }, { versions: { '2': '2026-12-09' } }), NOW);
    expect(c.sinceOf('qr_made:link')).toBe('2026-12-09');
    expect(c.measured(['qr_made:link'], '2026-12-02', '2026-12-08').value).toBeNull();
    expect(c.measured(['qr_made:link'], '2026-12-09', '2026-12-10')).toEqual({ value: 2, coverage: 1 });
    expect(c.measured(['qr_made:link'], '2026-12-05', '2026-12-10').coverage).toBeCloseTo(2 / 6);
    // Without a version 2 day, version 2 events haven't started.
    expect(counter(data({}), NOW).sinceOf('qr_made:link')).toBeNull();
    // Version 1 events start at the later of their introduction and the first stored day.
    expect(counter(data({}), NOW).sinceOf('home_view')).toBe('2026-12-02');
    expect(counter(data({}, { firstDay: '2026-12-01' }), NOW).sinceOf('search_landing:qr')).toBe('2026-12-03');
  });

  it('a comparison against a partly measured earlier period is withheld and explained', () => {
    const snap = snapshot(data({ home_view: { '2026-12-09': 4, '2026-12-10': 6 } }), NOW, 'd7');
    const k = snap.cmp(['home_view']);
    expect(k.now).toBe(10);
    expect(k.before).toBeNull();
    expect(k.caveat).toMatch(/Only measured from|partly measured|Not measured in the earlier/);
  });

  it('today is compared with all of yesterday, and says so', () => {
    const snap = snapshot(data({ home_view: { '2026-12-11': 2, '2026-12-10': 8 } }), NOW, 'today');
    expect(snap.cmp(['home_view'])).toMatchObject({ now: 2, before: 8, caveat: 'Today is partial; compared with a complete day.' });
  });
});

describe('product registry', () => {
  it('only names allowed events, and every live tool has an entry', () => {
    for (const p of PRODUCTS) for (const n of [...p.views, ...p.primary.events, ...p.secondary.flatMap((a) => a.events), ...p.errors.flatMap((a) => a.events), ...p.demo]) expect(isEvent(n), n).toBe(true);
    expect(PRODUCTS.map((p) => p.id).sort()).toEqual(['qr', 'split']);
  });
  it('demo events are never part of real usage', () => {
    for (const p of PRODUCTS) for (const d of p.demo) expect([...p.views, ...p.primary.events].includes(d)).toBe(false);
  });
});

describe('versions', () => {
  it('every name in ADDED_IN exists, and the current version covers it', () => {
    const families = new Set([...Object.keys(EVENTS), ...Object.keys(VARIANTS)]);
    for (const [v, names] of Object.entries(ADDED_IN)) {
      expect(Number(v)).toBeLessThanOrEqual(DEFS_VERSION);
      for (const n of names) expect(families.has(n), n).toBe(true);
    }
  });
});

describe('private settings', () => {
  it('reads targets, notes and thresholds, and drops what is wrong with a warning', () => {
    const { config, warnings } = parseConfig(JSON.stringify({
      targets: [
        { metric: 'outside_visits', target: 500, from: '2026-12-01', to: '2026-12-31', baseline: 120, baselineDate: '2026-11-30' },
        { metric: 'revenue', target: 5, from: '2026-12-01', to: '2026-12-31' },
        { metric: 'gsc_clicks', target: 30, from: '2026-12-31', to: '2026-12-01' },
        { metric: 'gsc_clicks', target: 0, from: '2026-12-01', to: '2026-12-31' },
      ],
      annotations: [{ date: '2026-12-07', kind: 'change', text: 'Redesign\n<b>live</b>' }, { date: 'soon', text: 'x' }, { date: '2026-12-01', kind: 'weird', text: 'Launch' }],
      thresholds: { minEvents: 5, minChange: -1 },
    }));
    expect(config.targets).toHaveLength(1);
    expect(config.targets[0]).toMatchObject({ metric: 'outside_visits', baseline: 120 });
    expect(warnings).toHaveLength(4);
    expect(config.annotations.map((a) => [a.date, a.kind])).toEqual([['2026-12-01', 'other'], ['2026-12-07', 'change']]);
    // Control characters are flattened; the text is shown with textContent, never as HTML.
    expect(config.annotations[1]!.text).toBe('Redesign <b>live</b>');
    expect(config.thresholds).toEqual({ minEvents: 5, minChange: DEFAULT_THRESHOLDS.minChange, minImpressions: DEFAULT_THRESHOLDS.minImpressions });
  });
  it('bad JSON or nothing gives the empty settings', () => {
    expect(parseConfig('{nope').config).toEqual(EMPTY_CONFIG);
    expect(parseConfig('{nope').warnings[0]).toMatch(/not valid JSON/);
    expect(parseConfig(undefined)).toEqual({ config: EMPTY_CONFIG, warnings: [] });
  });
});

describe('growth targets', () => {
  const t = { metric: 'split_groups' as const, target: 20, from: '2026-12-01', to: '2026-12-31' };
  it('current, remaining, progress and a straight-line pace (not a forecast)', () => {
    const c = counter(data({ group_created: { '2026-12-03': 2, '2026-12-11': 1 } }, { firstDay: '2026-12-01' }), NOW);
    const p = targetProgress(t, c, null);
    expect(p).toMatchObject({ current: 3, remaining: 17, status: 'in progress', countedTo: '2026-12-11' });
    expect(p.progress).toBeCloseTo(15);
    expect(p.linearPace).toBe(Math.round((20 * 11) / 31));
  });
  it('before and after the window', () => {
    const c = counter(data({}), NOW);
    expect(targetProgress({ ...t, from: '2027-01-01', to: '2027-01-31' }, c, null)).toMatchObject({ status: 'not started', current: null });
    expect(targetProgress({ ...t, from: '2026-11-01', to: '2026-11-30' }, c, null).status).toBe('ended');
  });
  it('remaining never goes below zero', () => {
    const c = counter(data({ group_created: { '2026-12-05': 25 } }), NOW);
    expect(targetProgress(t, c, null)).toMatchObject({ remaining: 0 });
  });
  it('Search Console targets use Google\'s daily rows, and say when not connected', () => {
    const c = counter(data({}), NOW);
    const s = testSearch();
    const p = targetProgress({ metric: 'gsc_impressions', target: 300, from: '2026-12-01', to: '2026-12-31' }, c, s);
    expect(p.current).toBe(s.daily.filter((d) => d.date >= '2026-12-01').reduce((a, d) => a + d.impressions, 0));
    expect(p.countedTo).toBe(s.to);
    expect(targetProgress({ metric: 'gsc_clicks', target: 30, from: '2026-12-01', to: '2026-12-31' }, c, null)).toMatchObject({ current: null, note: 'Search Console is not connected.' });
  });
});

describe('observations', () => {
  const base = { search: testSearch(), config: TEST_CONFIG, deviceCounted: false, targets: [] };

  it('describe separate totals as separate totals, and only above the evidence threshold', () => {
    const many = observe({ ...base, snap: snapshot(data({ split_create_view: { '2026-12-08': 33 }, group_created: { '2026-12-08': 3 } }), NOW, 'd7') });
    const split = many.find((i) => i.title.startsWith('Split: 3 groups created'))!;
    expect(split.title).toBe('Split: 3 groups created recorded alongside 33 page views');
    expect(split.level).toBe('investigate');
    expect(split.detail).toMatch(/separate anonymous counts/);
    const all = many.map((i) => `${i.title} ${i.detail}`).join(' ');
    expect(all).not.toMatch(/losing people|drop(ped)? off|abandon|conversion rate|caused|because of/i);

    const few = observe({ ...base, snap: snapshot(data({ split_create_view: { '2026-12-08': 6 }, group_created: { '2026-12-08': 0 } }), NOW, 'd7') });
    const small = few.find((i) => i.title.startsWith('Split:'))!;
    expect(small.small).toBe(true);
    expect(small.level).toBe('monitor');
  });

  it('does not call a change on tiny numbers', () => {
    // Both weeks after counting began: 2 visits, then 6.
    const snap = snapshot(data({ 'arrived:direct': { '2026-12-08': 2, '2026-12-15': 6 } }), new Date('2026-12-20T12:00:00Z'), 'd7');
    const v = observe({ ...base, snap }).find((i) => i.title.startsWith('Outside visits up'))!;
    expect(v.small).toBe(true);
    expect(v.detail).toMatch(/normal noise/);
  });

  it('separates confirmed technical problems from things to investigate', () => {
    const snap = snapshot(data({ save_error: { '2026-12-08': 2 }, 'create_problem:network': { '2026-12-09': 2 } }, { versions: { '2': '2026-12-02' } }), NOW, 'd7');
    expect(observe({ ...base, snap }).find((i) => i.level === 'problem')?.title).toBe('4 technical failures recorded');
  });

  it('flags Search Console opportunities only with enough impressions', () => {
    const list = observe({ ...base, snap: snapshot(data({}), NOW, 'd7') });
    expect(list.some((i) => i.title.includes('"free qr code generator no sign up" averages position 11.2'))).toBe(true);
    // 9 impressions is below the threshold of 30.
    expect(list.some((i) => i.title.includes('qr code keyring'))).toBe(false);
  });
});

describe('search console reading', () => {
  it('brands conservatively: "keyring" alone is ambiguous', () => {
    expect(brandOf('keyring.site')).toBe('branded');
    expect(brandOf('keyring site split')).toBe('branded');
    expect(brandOf('keyring split')).toBe('ambiguous');
    expect(brandOf('qr code keyring')).toBe('ambiguous');
    expect(brandOf('key ring qr')).toBe('ambiguous');
    expect(brandOf('split bills app')).toBe('non-branded');
  });
  it('finds new, gaining, losing, unclicked and nearly-there searches and pages with no impressions', () => {
    const f = findings(testSearch(), 30);
    expect(f.newQueries.map((q) => q.query)).toEqual(['split bills with housemates app', 'keyring.site']);
    expect(f.losing.map((q) => q.query)).toEqual(['qr code keyring', 'static qr code']);
    expect(f.noClicks.map((q) => q.query)).toContain('keyring split');
    expect(f.nearly.map((q) => q.query)).toEqual(['free qr code generator no sign up', 'split bills with housemates app']);
    expect(f.pagesWithout).toContain('/privacy');
    expect(f.pagesWithout).not.toContain('/qr');
  });
  it('reconciles Google clicks with our Google visits on settled days only, without forcing a match', () => {
    const d = testData();
    const r = reconcile(counter(d, NOW), testSearch());
    expect(r.to).toBe('2026-12-08');
    expect(r.rows.every((x) => x.date >= '2026-12-02' && x.date <= '2026-12-08')).toBe(true);
    expect(r.ours).toBe(r.rows.reduce((a, x) => a + x.ours, 0));
  });
});

describe('growth report', () => {
  const input = () => {
    const d = testData();
    const s = testSearch();
    return { data: d, search: s, index: testIndex(), deviceCounted: false, targets: computeTargets(d, s, NOW), focus: 'd7' as const, now: NOW };
  };

  it('has every required section', () => {
    const text = report(input());
    for (const h of [
      'Reporting periods and data completeness', 'Measurement definitions and limitations', 'Executive scorecard', 'Daily and weekly traffic history', 'Traffic sources',
      'Source by landing page', 'Google Search Console performance', 'Disclosed queries and page-level performance', 'Homepage and product discovery',
      'Per-product activation and meaningful usage', 'Sharing and distribution', 'Upcoming product interest', 'Product reliability and error categories',
      'Growth targets and progress', 'Dated notes', 'Automated observations', 'Missing or unavailable measurements', 'Event definitions and measurement start dates',
    ]) expect(text, h).toContain(h);
    expect(text).toMatch(/^Generated 2026-12-11 15:00:00 UTC/m);
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });

  it('reconciles: weekly totals add up to the daily total of outside visits', () => {
    const d = testData();
    const c = counter(d, NOW);
    const all = c.sum(Object.keys(d.counts).filter((n) => n.startsWith('arrived:')), '2026-12-02', '2026-12-11');
    const text = report(input());
    const weekTable = text.split('Weekly (Monday to Sunday) and monthly totals')[1]!.split('\n\n')[1]!;
    const weekly = weekTable.split('\n').filter((l) => l.startsWith('| w/c')).map((l) => Number(l.split('|')[2]));
    expect(weekly.length).toBe(2);
    expect(weekly.reduce((a, b) => a + b, 0)).toBe(all);
  });

  it('works with no data, no Search Console and no settings', () => {
    const text = report({ data: { days: [], counts: {}, from: '2026-12-11', to: '2026-12-11' }, search: { connected: false, reason: 'not_set' }, index: null, deviceCounted: true, targets: [], focus: 'd30', now: NOW });
    expect(text).toContain('Not connected (not_set)');
    expect(text).toContain('No targets set');
    expect(text).not.toMatch(/undefined|NaN/);
  });

  it('CSV and JSON exports carry every counted event and nothing else', () => {
    const d = testData();
    const csv = countsCsv(d, NOW).split('\n');
    expect(csv[0]!.split(',').slice(1).sort()).toEqual(Object.keys(d.counts).sort());
    expect(csv.filter(Boolean)).toHaveLength(1 + 10);
    const j = JSON.parse(exportJson(input()));
    expect(Object.keys(j.eventsMeasuredSince)).toEqual(ALL_EVENTS);
    expect(j.counts).toEqual(d.counts);
  });
});
