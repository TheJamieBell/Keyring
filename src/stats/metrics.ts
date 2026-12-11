/**
 * Sums over the daily counts, aware of when each event began to be measured, so a day before
 * an event existed reads as "not measured" rather than as a genuine zero.
 * Pure functions: no DOM, no network.
 */
import { SOURCE_KINDS, V1_SINCE, V1_SINCE_OVERRIDES, VARIANTS, versionOf } from '../analytics/events';
import type { StatsConfig, Target, TargetMetric } from './config';
import { TARGET_METRICS } from './config';
import { addDays, dayList, daysBetween, isoDay } from './periods';
import type { SearchReport } from './search';

export interface Data {
  days: string[];
  counts: Record<string, Record<string, number>>;
  from: string;
  to: string;
  firstDay?: string;
  versions?: Record<string, string>;
  config?: StatsConfig;
  configWarnings?: string[];
}

const fam = (k: keyof typeof VARIANTS) => (VARIANTS[k] as readonly string[]).map((v) => `${k}:${v}`);

/** Named groups of events used across the page and the report. */
export const SETS = {
  arrived: fam('arrived'),
  search: SOURCE_KINDS.search.map((s) => `arrived:${s}`),
  ai: SOURCE_KINDS.ai.map((s) => `arrived:${s}`),
  pageViews: ['home_view', 'split_create_view', 'qr_view', ...fam('guide_view')],
  guideViews: fam('guide_view'),
  joins: ['join_picked', 'join_added_self'],
  costs: ['cost_added_quick', 'cost_added_form'],
  qrExports: ['qr_download:png', 'qr_download:svg', 'qr_copy'],
  qrMade: fam('qr_made'),
  wants: fam('tool_want'),
};

/** What each target metric counts (our events), or which Search Console figure. */
export const METRIC_EVENTS: Record<TargetMetric, string[] | 'gsc_clicks' | 'gsc_impressions'> = {
  outside_visits: SETS.arrived,
  page_views: SETS.pageViews,
  split_groups: ['group_created'],
  qr_exports: SETS.qrExports,
  group_joins: SETS.joins,
  costs_added: SETS.costs,
  gsc_clicks: 'gsc_clicks',
  gsc_impressions: 'gsc_impressions',
};

export function counter(data: Data, now = new Date()) {
  const start = data.firstDay ?? data.days[0] ?? data.from;
  const today = isoDay(now);

  /** First day an event could have been counted, or null if it hasn't been measured yet. */
  const sinceOf = (name: string): string | null => {
    const v = versionOf(name);
    if (v === 1) {
      const s = V1_SINCE_OVERRIDES[name.split(':')[0]!] ?? V1_SINCE;
      return s > start ? s : start;
    }
    return data.versions?.[String(v)] ?? null;
  };
  /** Earliest day any of these names was measured. */
  const sinceAny = (names: string[]): string | null => names.map(sinceOf).filter((x): x is string => !!x).sort()[0] ?? null;

  const at = (names: string[], day: string) => names.reduce((a, n) => a + (data.counts[n]?.[day] ?? 0), 0);
  const sum = (names: string[], from: string, to: string) => dayList(from, to).reduce((a, d) => a + at(names, d), 0);

  /** A total that knows whether it was measured: null when none of the days were. */
  const measured = (names: string[], from: string | null, to: string | null): { value: number | null; coverage: number } => {
    if (!from || !to || from > to) return { value: null, coverage: 0 };
    const since = sinceAny(names);
    if (!since || since > to) return { value: null, coverage: 0 };
    const total = daysBetween(from, to) + 1;
    const cov = since <= from ? 1 : (daysBetween(since, to) + 1) / total;
    return { value: sum(names, from, to), coverage: cov };
  };

  return { start, today, sinceOf, sinceAny, at, sum, measured, series: (names: string[], days: string[]) => days.map((d) => at(names, d)) };
}
export type Counter = ReturnType<typeof counter>;

/* ---------- growth targets ---------- */

export interface TargetProgress {
  target: Target;
  label: string;
  current: number | null;
  remaining: number | null;
  /** 0..100+, null when not measurable. */
  progress: number | null;
  /** Where a straight line from 0 to the target would be by now (not a forecast). */
  linearPace: number | null;
  status: 'not started' | 'in progress' | 'ended';
  /** Last day included in "current". */
  countedTo: string | null;
  note: string;
}

export function targetProgress(t: Target, c: Counter, search: SearchReport | null): TargetProgress {
  const label = t.label ?? `${TARGET_METRICS[t.metric]} by ${t.to}`;
  const status: TargetProgress['status'] = c.today < t.from ? 'not started' : c.today > t.to ? 'ended' : 'in progress';
  const base = { target: t, label, status };
  const what = METRIC_EVENTS[t.metric];
  let current: number | null = null;
  let countedTo: string | null = null;
  let note = '';

  if (status === 'not started') {
    return { ...base, current: null, remaining: t.target, progress: null, linearPace: null, countedTo: null, note: `Counting starts ${t.from}.` };
  }
  if (Array.isArray(what)) {
    countedTo = t.to < c.today ? t.to : c.today;
    const m = c.measured(what, t.from, countedTo);
    current = m.value;
    note = m.value === null ? 'Not measured yet.' : m.coverage < 1 ? `Measured only from ${c.sinceAny(what)}.` : 'Our counts, UTC days, today included so far.';
  } else if (search) {
    countedTo = t.to < search.to ? t.to : search.to;
    const rows = search.daily.filter((d) => d.date >= t.from && d.date <= countedTo!);
    current = rows.reduce((a, d) => a + (what === 'gsc_clicks' ? d.clicks : d.impressions), 0);
    const earliest = search.daily[0]?.date;
    note = `Search Console, Google's Pacific-time days, to ${countedTo} (about two days behind; the last days are provisional).`;
    if (earliest && earliest > t.from) note += ` Daily rows only go back to ${earliest}.`;
  } else {
    note = 'Search Console is not connected.';
  }

  const span = daysBetween(t.from, t.to) + 1;
  const elapsed = countedTo ? Math.min(span, Math.max(0, daysBetween(t.from, countedTo) + 1)) : 0;
  return {
    ...base,
    current,
    remaining: current === null ? null : Math.max(0, t.target - current),
    progress: current === null ? null : (current / t.target) * 100,
    linearPace: countedTo ? Math.round((t.target * elapsed) / span) : null,
    countedTo,
    note,
  };
}

/** Days from `from` to `to` that a GSC window and our UTC days both cover, for reconciliation. */
export function overlapDays(a: [string, string], b: [string, string]): string[] {
  const from = a[0] > b[0] ? a[0] : b[0];
  const to = a[1] < b[1] ? a[1] : b[1];
  return dayList(from, to);
}

export { addDays };
