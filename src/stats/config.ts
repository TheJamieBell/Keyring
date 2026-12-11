/**
 * Private stats settings: growth targets, dated notes ("annotations") and how much evidence
 * the automatic observations need before they say anything.
 *
 * They live in the Worker secret STATS_CONFIG (JSON), not in this public repository, and are
 * only returned with the password-protected stats. Edit them in Cloudflare (keyring-sync,
 * Settings, Variables and Secrets) with no deploy. An example is in docs/stats.md.
 *
 * Shared by the Worker (which checks the JSON) and the stats page (which uses it).
 * Strict on purpose: unknown metrics, bad dates or long text are dropped with a warning.
 */

/** Measures a target can track. Each is defined in metrics.ts. */
export const TARGET_METRICS = {
  outside_visits: 'Outside visits',
  gsc_impressions: 'Google impressions (Search Console)',
  gsc_clicks: 'Google clicks (Search Console)',
  split_groups: 'Split groups created',
  qr_exports: 'QR codes downloaded or copied',
  group_joins: 'Split join events',
  costs_added: 'Split costs added',
  page_views: 'Public page views',
} as const;
export type TargetMetric = keyof typeof TARGET_METRICS;

export const ANNOTATION_KINDS = ['launch', 'campaign', 'change', 'seo', 'guide', 'other'] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export interface Target {
  metric: TargetMetric;
  /** Optional display name, e.g. "December: outside visits". */
  label?: string;
  target: number;
  /** Counting window, inclusive (UTC days; Search Console metrics use Google's Pacific-time days). */
  from: string;
  to: string;
  baseline?: number;
  baselineDate?: string;
}

export interface Annotation {
  date: string;
  kind: AnnotationKind;
  text: string;
}

export interface Thresholds {
  /** Fewest events behind a ratio before an observation mentions it. */
  minEvents: number;
  /** Fewest events in the earlier period before a change is called out. */
  minChange: number;
  /** Fewest impressions before a search query gets its own observation. */
  minImpressions: number;
}

export interface StatsConfig {
  targets: Target[];
  annotations: Annotation[];
  thresholds: Thresholds;
}

export const DEFAULT_THRESHOLDS: Thresholds = { minEvents: 20, minChange: 10, minImpressions: 30 };
export const EMPTY_CONFIG: StatsConfig = { targets: [], annotations: [], thresholds: DEFAULT_THRESHOLDS };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (x: unknown): x is string => typeof x === 'string' && DATE.test(x) && !Number.isNaN(Date.parse(x + 'T00:00:00Z'));
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1e9;
const cleanText = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

/** Read STATS_CONFIG. Never throws: problems come back as warnings and the rest is kept. */
export function parseConfig(raw: string | undefined | null): { config: StatsConfig; warnings: string[] } {
  const warnings: string[] = [];
  if (!raw || !raw.trim()) return { config: EMPTY_CONFIG, warnings };
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw);
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error();
  } catch {
    return { config: EMPTY_CONFIG, warnings: ['STATS_CONFIG is not valid JSON, so no targets or notes are shown.'] };
  }

  const targets: Target[] = [];
  for (const [i, t] of (Array.isArray(j.targets) ? j.targets : []).slice(0, 30).entries()) {
    const o = t as Record<string, unknown>;
    if (typeof o.metric !== 'string' || !(o.metric in TARGET_METRICS)) { warnings.push(`Target ${i + 1}: unknown metric "${cleanText(o.metric, 40)}".`); continue; }
    if (!isCount(o.target) || o.target === 0) { warnings.push(`Target ${i + 1}: target must be a positive number.`); continue; }
    if (!isDate(o.from) || !isDate(o.to) || o.from > o.to) { warnings.push(`Target ${i + 1}: from and to must be dates (YYYY-MM-DD), from first.`); continue; }
    const out: Target = { metric: o.metric as TargetMetric, target: o.target, from: o.from, to: o.to };
    const label = cleanText(o.label, 80);
    if (label) out.label = label;
    if (isCount(o.baseline)) out.baseline = o.baseline;
    if (isDate(o.baselineDate)) out.baselineDate = o.baselineDate;
    targets.push(out);
  }

  const annotations: Annotation[] = [];
  for (const [i, a] of (Array.isArray(j.annotations) ? j.annotations : []).slice(0, 200).entries()) {
    const o = a as Record<string, unknown>;
    const text = cleanText(o.text, 140);
    if (!isDate(o.date) || !text) { warnings.push(`Note ${i + 1}: needs a date (YYYY-MM-DD) and some text.`); continue; }
    const kind = (ANNOTATION_KINDS as readonly string[]).includes(o.kind as string) ? (o.kind as AnnotationKind) : 'other';
    annotations.push({ date: o.date, kind, text });
  }
  annotations.sort((a, b) => a.date.localeCompare(b.date));

  const th = (j.thresholds ?? {}) as Record<string, unknown>;
  const pick = (k: keyof Thresholds) => (isCount(th[k]) && (th[k] as number) >= 1 && (th[k] as number) <= 10_000 ? (th[k] as number) : DEFAULT_THRESHOLDS[k]);
  return { config: { targets, annotations, thresholds: { minEvents: pick('minEvents'), minChange: pick('minChange'), minImpressions: pick('minImpressions') } }, warnings };
}
