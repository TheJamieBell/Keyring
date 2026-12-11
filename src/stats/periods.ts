/**
 * Reporting periods, comparisons and calendar totals over daily counts.
 * Pure functions (no DOM, no network), so the boundaries can be tested.
 *
 * All our days are UTC calendar days, because that's how the Worker stores them.
 * There is no hourly data, so there is no true "last 24 hours": see PERIOD_NOTES.
 *
 * "Last N days" means the N most recent complete days, ending yesterday, compared with the
 * N days before that. Today is always partial, so it is shown on its own and labelled.
 */

export type PeriodId = 'today' | 'yesterday' | 'last24h' | 'd7' | 'd14' | 'd30' | 'd90' | 'all';

export interface Period {
  id: PeriodId;
  label: string;
  /** Inclusive UTC days. Empty when the period can't be measured (from > to). */
  from: string;
  to: string;
  prevFrom: string | null;
  prevTo: string | null;
  /** Today is still being counted. */
  partial: boolean;
  /** Share of the current period's days that fall on or after measurement began (0..1). */
  coverage: number;
  /** The earlier period is only partly measured (it started before counting did). */
  prevCoverage: number;
  /** Not measurable with daily totals. */
  unavailable?: string;
}

export const PERIOD_IDS: PeriodId[] = ['today', 'yesterday', 'last24h', 'd7', 'd14', 'd30', 'd90', 'all'];
export const PERIOD_LABELS: Record<PeriodId, string> = {
  today: 'Today so far',
  yesterday: 'Yesterday',
  last24h: 'Last 24 hours',
  d7: 'Last 7 days',
  d14: 'Last 14 days',
  d30: 'Last 30 days',
  d90: 'Last 90 days',
  all: 'Since counting began',
};

export const PERIOD_NOTES = {
  utc: 'Days are UTC calendar days (the same as UK time in winter; one hour behind UK time in summer).',
  complete: '"Last N days" are the N most recent complete days, ending yesterday, compared with the N days before.',
  today: 'Today is partial: it is compared with all of yesterday, so a lower number is expected.',
  last24h: 'Not available: counts are stored as daily totals, so a rolling 24 hours can\'t be measured. Use today and yesterday instead.',
};

const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => isoDay(new Date(Date.parse(s + 'T00:00:00Z') + n * DAY));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);

export function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  if (!from || !to || from > to) return out;
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** How much of the UTC day has passed (0..1). */
export const dayFraction = (now: Date) => (now.getTime() - Date.parse(isoDay(now) + 'T00:00:00Z')) / DAY;

function coverage(from: string, to: string, start: string): number {
  if (!from || from > to) return 0;
  const total = daysBetween(from, to) + 1;
  if (start <= from) return 1;
  if (start > to) return 0;
  return (daysBetween(start, to) + 1) / total;
}

/** The days of a period and the one before. `start` is the first day anything was counted. */
export function period(id: PeriodId, now: Date, start: string): Period {
  const today = isoDay(now);
  const yesterday = addDays(today, -1);
  const mk = (from: string, to: string, prevFrom: string | null, prevTo: string | null, partial = false): Period => ({
    id, label: PERIOD_LABELS[id], from, to, prevFrom, prevTo, partial,
    coverage: coverage(from, to, start),
    prevCoverage: prevFrom && prevTo ? coverage(prevFrom, prevTo, start) : 0,
  });
  switch (id) {
    case 'today':
      return mk(today, today, yesterday, yesterday, true);
    case 'yesterday':
      return mk(yesterday, yesterday, addDays(today, -2), addDays(today, -2));
    case 'last24h':
      return { ...mk(today, today, null, null, true), unavailable: PERIOD_NOTES.last24h };
    case 'all':
      return mk(start <= today ? start : today, today, null, null, true);
    default: {
      const n = Number(id.slice(1));
      const from = addDays(yesterday, -(n - 1));
      const prevTo = addDays(from, -1);
      return mk(from, yesterday, addDays(prevTo, -(n - 1)), prevTo);
    }
  }
}

/* ---------- changes ---------- */

export interface Change {
  now: number;
  before: number | null;
  abs: number | null;
  /** null when there's nothing to compare against (before is 0 or unknown). */
  pct: number | null;
  text: string;
}

/** Absolute and percentage change. With nothing before, says so instead of "+∞%". */
export function change(now: number, before: number | null): Change {
  if (before === null) return { now, before, abs: null, pct: null, text: 'No earlier period' };
  const abs = now - before;
  if (before === 0) return { now, before, abs, pct: null, text: now === 0 ? 'No change' : `+${fmt(abs)} (none before)` };
  const pct = (abs / before) * 100;
  const sign = abs > 0 ? '+' : abs < 0 ? '−' : '';
  return { now, before, abs, pct, text: abs === 0 ? 'No change' : `${sign}${fmt(Math.abs(abs))} (${sign}${Math.abs(pct) < 10 ? Math.abs(pct).toFixed(1) : Math.round(Math.abs(pct))}%)` };
}

/** A part as a share of a whole, as text. "–" when the whole is zero. */
export const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(whole >= 100 ? 1 : 0)}%` : '–');

const fmt = (n: number) => n.toLocaleString('en-GB');

/* ---------- calendar totals ---------- */

export interface Bucket {
  /** Monday of the week, or the first of the month. */
  start: string;
  end: string;
  label: string;
  total: number;
  /** Still being counted (contains today), or began before counting did. */
  partial: boolean;
  /** Days in the bucket that were measured. */
  measuredDays: number;
  days: number;
}

/** Monday of the ISO week containing `day`. */
export function weekStart(day: string): string {
  const dow = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; // Mon = 0
  return addDays(day, -dow);
}

export function weeks(values: (d: string) => number, start: string, today: string): Bucket[] {
  const out: Bucket[] = [];
  for (let w = weekStart(start); w <= today; w = addDays(w, 7)) {
    const end = addDays(w, 6);
    const ds = dayList(w < start ? start : w, end > today ? today : end);
    out.push({ start: w, end, label: `w/c ${w}`, total: ds.reduce((a, d) => a + values(d), 0), partial: w < start || end >= today, measuredDays: ds.length, days: 7 });
  }
  return out;
}

export function months(values: (d: string) => number, start: string, today: string): Bucket[] {
  const out: Bucket[] = [];
  for (let m = start.slice(0, 7) + '-01'; m <= today; ) {
    const next = new Date(Date.parse(m + 'T00:00:00Z'));
    next.setUTCMonth(next.getUTCMonth() + 1);
    const end = addDays(isoDay(next), -1);
    const ds = dayList(m < start ? start : m, end > today ? today : end);
    out.push({ start: m, end, label: m.slice(0, 7), total: ds.reduce((a, d) => a + values(d), 0), partial: m < start || end >= today, measuredDays: ds.length, days: daysBetween(m, end) + 1 });
    m = isoDay(next);
  }
  return out;
}

/** Trailing 7-day average for each day; null until 7 measured days exist. */
export function rolling7(values: number[]): (number | null)[] {
  return values.map((_, i) => (i < 6 ? null : values.slice(i - 6, i + 1).reduce((a, b) => a + b, 0) / 7));
}

/** Highest day, and highest complete week. Ties go to the earlier one. */
export function peaks(values: (d: string) => number, start: string, today: string) {
  let bestDay: { day: string; n: number } | null = null;
  for (const d of dayList(start, today)) {
    const n = values(d);
    if (n > 0 && (!bestDay || n > bestDay.n)) bestDay = { day: d, n };
  }
  let bestWeek: Bucket | null = null;
  for (const w of weeks(values, start, today)) if (!w.partial && w.total > 0 && (!bestWeek || w.total > bestWeek.total)) bestWeek = w;
  return { bestDay, bestWeek };
}
