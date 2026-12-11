/**
 * Keyring growth dashboard, private to the owner. The server checks the password (a Worker
 * secret); this page only asks for it and keeps it for this browser tab.
 *
 * Sources:
 *  - our anonymous daily totals (event names per day; nothing about any person or group)
 *  - Google Search Console and its URL Inspection, read through the Worker, once connected
 *  - private settings (targets, dated notes, thresholds) from the STATS_CONFIG secret
 *
 * Sections: overview, acquisition, organic search, product discovery, product usage, sharing,
 * upcoming product demand, reliability, growth targets, then definitions. The Markdown report
 * (Download report) carries all of it, with raw tables, for review elsewhere.
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import '../home/home.css';
import './stats.css';
import { PAGES, PLACEMENTS, PLACEMENT_LABELS, SOURCE_KINDS, VARIANTS, type SourceKind } from '../analytics/events';
import { PRODUCTS } from '../analytics/products';
import { isNoCount, setNoCount } from '../analytics/track';
import { TOOLS } from '../tools';
import { EMPTY_CONFIG, TARGET_METRICS, type Annotation } from './config';
import {
  ALL_EVENTS, DISCREPANCY_REASONS, KIND_LABELS, LEVEL_TEXT, SOURCE_LABELS, computeTargets, eventLabel, observe, pageLabel, pageTitle, reconcile, snapshot, toolName,
  type Compared, type Insight, type Snapshot,
} from './insights';
import { SETS, type Data, type TargetProgress } from './metrics';
import { PERIOD_NOTES, addDays, dayList, peaks, rolling7, share, weeks, type PeriodId } from './periods';
import { countsCsv, exportJson, report } from './report';
import { BRAND_LABELS, SEARCH_NOTES, brandOf, findings, shortUrl, type Index, type Search, type SearchReport } from './search';

const app = document.getElementById('app')!;
const PERIOD_CHOICES: PeriodId[] = ['today', 'yesterday', 'd7', 'd14', 'd30', 'd90', 'all'];
const PERIOD_KEY = 'keyring.stats.period';
let periodId: PeriodId = (() => {
  try {
    const v = sessionStorage.getItem(PERIOD_KEY) as PeriodId | null;
    return v && PERIOD_CHOICES.includes(v) ? v : 'd30';
  } catch {
    return 'd30';
  }
})();

/* ---------- tiny DOM helper: strings are always text ---------- */
type Kid = Node | string | number | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kid[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
const svgEl = (tag: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
/** Change text for a table cell: "not comparable" when the earlier period wasn't fully measured. */
const chg = (k: Compared) => (k.now === null ? 'not measured' : k.before === null && k.caveat ? 'not comparable' : k.change.text);
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '–' : n.toLocaleString('en-GB'));
const shortDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/* ---------- data ---------- */

/* The password lives in this tab's session storage only, so a refresh doesn't ask again. */
const PW_KEY = 'keyring.stats.pw';
const pw = {
  get(): string { try { return sessionStorage.getItem(PW_KEY) ?? ''; } catch { return ''; } },
  set(v: string) { try { if (v) sessionStorage.setItem(PW_KEY, v); else sessionStorage.removeItem(PW_KEY); } catch { /* private mode: ask each time */ } },
};
let password = pw.get();

class Locked extends Error {}
class TooMany extends Error {}
class NotSet extends Error {}

async function load(): Promise<Data> {
  const res = await fetch('/api/stats?days=all', { headers: { 'X-Stats-Password': password }, cache: 'no-store' });
  if (res.status === 401) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw body.error === 'not_configured' ? new NotSet() : new Locked();
  }
  if (res.status === 429) throw new TooMany();
  if (!res.ok) throw new Error('failed');
  return res.json();
}

async function loadJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path, { headers: { 'X-Stats-Password': password }, cache: 'no-store' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

function lockScreen(message?: string) {
  const input = el('input', { type: 'password', id: 'stats-pw', autocomplete: 'current-password', required: '', class: 'pw__input' }) as HTMLInputElement;
  const form = el(
    'form',
    { class: 'pw' },
    el('h1', {}, 'Keyring in numbers'),
    el('p', { class: 'note' }, 'This page is private. Enter the password to see the totals.'),
    el('label', { for: 'stats-pw', class: 'pw__label' }, 'Password'),
    input,
    message ? el('p', { class: 'pw__error', role: 'alert' }, message) : null,
    el('button', { type: 'submit', class: 'btn btn--primary' }, 'Show the numbers'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    password = input.value;
    void show(true);
  });
  app.replaceChildren(form);
  input.focus();
}

/* ---------- pieces ---------- */

/** Daily bars, an optional dashed 7-day average, and pink markers on days with a note. */
function dailyChart(title: string, sub: string, values: number[], days: string[], notes: Annotation[] = [], avg?: (number | null)[]) {
  const W = 560, H = 170, padL = 28, padB = 22, padT = 14;
  if (!days.length) return panel(title, sub, el('p', { class: 'panel__sub' }, 'No days to show yet.'));
  const max = Math.max(1, ...values, ...(avg ?? []).map((x) => x ?? 0));
  const nice = max <= 1 ? 1 : max <= 10 ? Math.ceil(max / 2) * 2 : Math.ceil(max / 10) * 10;
  const bw = (W - padL) / values.length;
  const y = (v: number) => H - padB - ((H - padT - padB) * v) / nice;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}: ${fmt(values.reduce((a, b) => a + b, 0))} in total from ${shortDate(days[0]!)} to ${shortDate(days[days.length - 1]!)}` });
  for (const f of nice >= 4 ? [0, 0.5, 1] : [0, 1]) {
    const yy = y(nice * f);
    svg.append(svgEl('line', { x1: padL, x2: W, y1: yy, y2: yy, class: 'gridline' }));
    const t = svgEl('text', { x: padL - 6, y: yy + 4, 'text-anchor': 'end' });
    t.textContent = fmt(Math.round(nice * f));
    svg.append(t);
  }
  const tip = el('div', { class: 'tip', hidden: '' });
  const noteOn = new Map<string, Annotation[]>();
  for (const n of notes) noteOn.set(n.date, [...(noteOn.get(n.date) ?? []), n]);
  values.forEach((v, i) => {
    const h = H - padB - y(v);
    const x = padL + i * bw + 1;
    const w = Math.max(1, bw - 2);
    const hit = svgEl('rect', { x: padL + i * bw, y: padT, width: bw, height: H - padT - padB, class: 'hit' });
    const bar = svgEl('rect', { x, y: H - padB - h, width: w, height: Math.max(h, v ? 2 : 0), rx: Math.min(4, w / 2), class: 'bar' });
    const dayNotes = noteOn.get(days[i]!) ?? [];
    const label = `${shortDate(days[i]!)}: ${fmt(v)}${avg?.[i] != null ? ` (7-day avg ${avg[i]!.toFixed(1)})` : ''}${dayNotes.map((n) => ` · ${n.text}`).join('')}`;
    hit.addEventListener('mouseenter', () => {
      tip.textContent = label;
      tip.hidden = false;
      tip.style.left = `${((x + w / 2) / W) * 100}%`;
      tip.style.top = `${((H - padB - h) / H) * 100}%`;
      bar.classList.add('is-hot');
    });
    hit.addEventListener('mouseleave', () => {
      tip.hidden = true;
      bar.classList.remove('is-hot');
    });
    svg.append(hit, bar);
    if (dayNotes.length) {
      svg.append(svgEl('line', { x1: x + w / 2, x2: x + w / 2, y1: padT - 6, y2: H - padB, class: 'note-mark', 'stroke-dasharray': '2 3' }));
      svg.append(svgEl('circle', { cx: x + w / 2, cy: padT - 6, r: 4, class: 'note-dot' }));
    }
  });
  if (avg) {
    const pts = avg.map((a, i) => (a === null ? null : `${padL + i * bw + bw / 2},${y(a)}`)).filter(Boolean);
    if (pts.length > 1) svg.append(svgEl('polyline', { points: pts.join(' '), class: 'avg' }));
  }
  for (const [i, anchor] of [[0, 'start'], [values.length - 1, 'end']] as const) {
    const t = svgEl('text', { x: anchor === 'start' ? padL : W, y: H - 6, 'text-anchor': anchor });
    t.textContent = shortDate(days[i]!);
    svg.append(t);
  }
  const visibleNotes = notes.filter((n) => n.date >= days[0]! && n.date <= days[days.length - 1]!);
  return el(
    'section',
    { class: 'panel' },
    el('h3', {}, title),
    el('p', { class: 'panel__sub' }, sub),
    el('div', { class: 'chart' }, svg, tip),
    avg || visibleNotes.length
      ? el('ul', { class: 'legend' }, avg ? el('li', {}, 'Dashed line: 7-day average') : null, ...visibleNotes.map((n) => el('li', {}, `${shortDate(n.date)}: ${n.text}`)))
      : null,
  );
}

function hbars(rows: { label: string; n: number | null }[]) {
  const max = Math.max(1, ...rows.map((r) => r.n ?? 0));
  return el(
    'div',
    { class: 'hbars' },
    ...rows.map((r) => {
      const fill = el('div', { class: 'hbar__fill' });
      fill.style.width = `${((r.n ?? 0) / max) * 100}%`;
      return el('div', { class: 'hbar' }, el('span', { class: 'hbar__label', title: r.label }, r.label), el('div', { class: 'hbar__track' }, fill), el('span', { class: 'hbar__n' }, r.n === null ? 'not measured' : fmt(r.n)));
    }),
  );
}

function panel(title: string, sub: string, ...body: Kid[]) {
  return el('section', { class: 'panel' }, el('h3', {}, title), sub ? el('p', { class: 'panel__sub' }, sub) : null, ...body);
}

function section(id: string, title: string, intro: string, ...kids: Kid[]) {
  return el('section', { class: 'sec', id, 'aria-labelledby': `${id}-h` }, el('h2', { id: `${id}-h` }, title), intro ? el('p', { class: 'note' }, intro) : null, ...kids);
}

function table(cols: { label: string; num?: boolean }[], rows: (string | number | null | Node)[][], empty = 'Nothing yet.') {
  if (!rows.length) return el('p', { class: 'panel__sub' }, empty);
  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el('thead', {}, el('tr', {}, ...cols.map((c) => el('th', c.num ? { class: 'num' } : {}, c.label)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v, i) => el('td', cols[i]?.num ? { class: 'num' } : { class: 'wrap' }, v === null ? '–' : typeof v === 'number' ? fmt(v) : v))))),
    ),
  );
}

/** A headline number with its change, and a caveat when the comparison needs care. */
function tile(label: string, k: Compared, vs: string) {
  const d = k.now === null ? 'Not measured yet' : k.before === null ? (vs ? 'No comparable earlier period' : '') : `${k.change.text} vs ${vs}`;
  return el(
    'div',
    { class: 'tile', title: k.caveat ?? '' },
    el('span', { class: 'tile__k' }, label),
    el('span', { class: 'tile__v' }, k.now === null ? '–' : fmt(k.now)),
    d ? el('span', { class: 'tile__d' }, d) : null,
    k.caveat && k.now !== null ? el('span', { class: 'caveat' }, k.caveat) : null,
  );
}

function insightList(list: Insight[]) {
  if (!list.length) return el('p', { class: 'panel__sub' }, 'Nothing stands out.');
  return el(
    'ul',
    { class: 'insights' },
    ...list.map((i) => el('li', { class: `insight insight--${i.level}` }, el('span', { class: 'insight__tag' }, LEVEL_TEXT[i.level]), el('div', {}, el('b', {}, i.title, i.small ? el('span', { class: 'insight__small' }, 'small sample') : null), el('p', {}, i.detail)))),
  );
}

/* ---------- Organic search ---------- */

const pctText = (x: number) => `${(x * 100).toFixed(1)}%`;
const posText = (x: number | null) => (x ? x.toFixed(1) : '–');

function searchSetup(s: Search, onRetry: () => void) {
  const retry = el('button', { type: 'button', class: 'btn' }, 'Check again');
  retry.addEventListener('click', onRetry);
  const problem: Record<string, string> = {
    bad_key: "The key saved in Cloudflare isn't a valid key file.",
    auth: 'Google refused the key. Check the Search Console API is enabled for the project, and the key file is current.',
    no_site: 'The key works, but it has no access to keyring.site yet. Add its email in Search Console (step 4).',
    error: 'Google returned an error.',
  };
  const status = s && !s.connected && s.reason !== 'not_set'
    ? el('div', { class: 'callout' }, el('b', {}, problem[s.reason] ?? 'Not connected.'), s.detail ? el('p', {}, s.detail) : null, s.account ? el('p', {}, 'Key email: ', el('code', {}, s.account)) : null)
    : null;
  return el(
    'div',
    { class: 'panel setup' },
    el('h3', {}, 'Connect Google Search Console'),
    el('p', { class: 'panel__sub' }, "This shows the searches Keyring appears for, its position and clicks, right here and in the report. It's read-only, and takes about 10 minutes once."),
    status,
    el(
      'ol',
      { class: 'steps' },
      el('li', {}, 'Go to ', el('b', {}, 'console.cloud.google.com'), ' and create a project, e.g. "keyring-stats".'),
      el('li', {}, 'In ', el('b', {}, 'APIs & Services, Library'), ', find ', el('b', {}, 'Google Search Console API'), ' and press Enable.'),
      el('li', {}, 'In ', el('b', {}, 'IAM & Admin, Service accounts'), ', create one called "keyring-stats" (skip the optional roles). Open it, go to ', el('b', {}, 'Keys, Add key, Create new key, JSON'), '. A file downloads.'),
      el('li', {}, 'In ', el('b', {}, 'Search Console, Settings, Users and permissions'), ", add the service account's email (it ends in iam.gserviceaccount.com) with ", el('b', {}, 'Restricted'), ' permission.'),
      el('li', {}, 'In ', el('b', {}, 'Cloudflare, keyring-sync, Settings, Variables and Secrets'), ', add a ', el('b', {}, 'Secret'), ' named ', el('code', {}, 'GSC_SERVICE_ACCOUNT'), ' and paste the whole downloaded file as its value. Then delete the file from your computer.'),
      el('li', {}, 'Come back here and press Check again.'),
    ),
    retry,
  );
}

function searchSection(s: SearchReport, index: Index, notes: Annotation[], minImpressions: number, snap: Snapshot) {
  const f = findings(s, minImpressions);
  const days = dayList(addDays(s.to, -89), s.to);
  const byDay = new Map(s.daily.map((d) => [d.date, d]));
  const cmpW = (w: { totals: { impressions: number; clicks: number } ; prevTotals: { impressions: number; clicks: number } }, k: 'impressions' | 'clicks'): Compared => {
    const now = w.totals[k], before = w.prevTotals[k];
    const abs = now - before;
    return { now, before, caveat: null, change: { now, before, abs, pct: before ? (abs / before) * 100 : null, text: before === 0 ? (now ? `+${fmt(now)} (none before)` : 'No change') : `${abs >= 0 ? '+' : '−'}${fmt(Math.abs(abs))} (${abs >= 0 ? '+' : '−'}${Math.round(Math.abs(abs / before) * 100)}%)` } };
  };
  const qCols = [{ label: 'Search' }, { label: 'Brand' }, { label: 'Shown', num: true }, { label: 'Before', num: true }, { label: 'Clicks', num: true }, { label: 'CTR', num: true }, { label: 'Position', num: true }, { label: 'Before', num: true }];
  const qRow = (q: SearchReport['queryTotals'][number]) => [q.query, BRAND_LABELS[brandOf(q.query)].replace('Clearly ', ''), q.impressions, q.prevImpressions, q.clicks, pctText(q.ctr), posText(q.position), q.prevPosition === null ? 'new' : posText(q.prevPosition)];
  const r = reconcile(snap.c, s);
  return [
    el('p', { class: 'note' }, `${s.site}. 28 days from ${s.from} to ${s.to} (Google's Pacific-time days), against the 28 before. First provisional day: ${s.firstIncompleteDate ?? 'not stated'}. Cached for a few hours.`),
    el('div', { class: 'tiles' },
      tile('Impressions, 7 days', cmpW(s.week, 'impressions'), 'previous 7'),
      tile('Impressions, 28 days', cmpW(s, 'impressions'), 'previous 28'),
      tile('Clicks, 28 days', cmpW(s, 'clicks'), 'previous 28'),
      tile('Impressions, 90 days', cmpW(s.quarter, 'impressions'), 'previous 90'),
      el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, 'Click rate, 28 days'), el('span', { class: 'tile__v' }, pctText(s.totals.ctr)), el('span', { class: 'tile__d' }, `${pctText(s.prevTotals.ctr)} before`)),
      el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, 'Average position'), el('span', { class: 'tile__v' }, posText(s.totals.position)), el('span', { class: 'tile__d' }, `${posText(s.prevTotals.position)} before (lower is higher up)`)),
    ),
    el('div', { class: 'panels' },
      dailyChart('Impressions', 'Per day, last 90 days', days.map((d) => byDay.get(d)?.impressions ?? 0), days, notes),
      dailyChart('Clicks', 'Per day, last 90 days', days.map((d) => byDay.get(d)?.clicks ?? 0), days, notes),
    ),
    el('details', { class: 'panel' }, el('summary', {}, el('b', {}, 'How to read Search Console numbers')), el('ul', {}, ...SEARCH_NOTES.map((n) => el('li', {}, n)))),
    el('div', { class: 'panels' },
      panel('Branded or not', 'Searches are only "branded" when they clearly name keyring.site. "keyring" alone is an everyday word, so it counts as ambiguous.', table([{ label: '' }, { label: 'Searches', num: true }, { label: 'Shown', num: true }, { label: 'Clicks', num: true }], (Object.keys(f.brand) as (keyof typeof f.brand)[]).map((b) => [BRAND_LABELS[b], f.brand[b].queries, f.brand[b].impressions, f.brand[b].clicks]))),
      panel('Countries and devices', '28 days, by impressions', el('div', { class: 'stack' }, hbars(s.countries.map((c) => ({ label: c.country.toUpperCase(), n: c.impressions }))), hbars(s.devices.map((d) => ({ label: d.device.charAt(0) + d.device.slice(1).toLowerCase(), n: d.impressions }))))),
    ),
    panel('Searches that show Keyring', 'Top 30 by impressions, all pages together.', table(qCols, [...s.queryTotals].sort((a, b) => b.impressions - a.impressions).slice(0, 30).map(qRow), 'No searches yet. New sites can take a few weeks to appear.')),
    panel(`Positions 5 to 20 (${minImpressions}+ impressions)`, 'Often the closest to more clicks. Few impressions can move a position a long way.', table([{ label: 'Search' }, { label: 'Page' }, { label: 'Shown', num: true }, { label: 'Clicks', num: true }, { label: 'Position', num: true }], f.nearly.slice(0, 15).map((q) => [q.query, shortUrl(q.page), q.impressions, q.clicks, posText(q.position)]), 'None with enough impressions yet.')),
    el('div', { class: 'panels' },
      panel('New searches', 'Impressions now, none in the previous 28 days', table([{ label: 'Search' }, { label: 'Shown', num: true }, { label: 'Position', num: true }], f.newQueries.slice(0, 12).map((q) => [q.query, q.impressions, posText(q.position)]))),
      panel('Shown but not clicked', 'Impressions with no clicks', table([{ label: 'Search' }, { label: 'Shown', num: true }, { label: 'Position', num: true }], f.noClicks.slice(0, 12).map((q) => [q.query, q.impressions, posText(q.position)]))),
      panel('Gaining impressions', '', table([{ label: 'Search' }, { label: 'Now', num: true }, { label: 'Before', num: true }], f.gaining.slice(0, 10).map((q) => [q.query, q.impressions, q.prevImpressions]))),
      panel('Losing impressions', 'Including searches with none now', table([{ label: 'Search' }, { label: 'Now', num: true }, { label: 'Before', num: true }], f.losing.slice(0, 10).map((q) => [q.query, q.impressions, q.prevImpressions]))),
    ),
    panel('Pages', `28 days against the 28 before. No impressions: ${f.pagesWithout.length ? f.pagesWithout.join(', ') : 'none'}.`, table(
      [{ label: 'Page' }, { label: 'Shown', num: true }, { label: 'Before', num: true }, { label: 'Clicks', num: true }, { label: 'Position', num: true }, { label: 'Before', num: true }],
      [...s.pages].sort((a, b) => b.impressions - a.impressions).map((pg) => [shortUrl(pg.page), pg.impressions, pg.prevImpressions, pg.clicks, posText(pg.position), posText(pg.prevPosition)]),
    )),
    indexPanel(index),
    panel('Google clicks and our Google visits', 'These measure different things and are not forced to match. Settled days only.', el('div', { class: 'stack' },
      el('div', { class: 'tiles' },
        el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, `Search Console clicks, ${r.from} to ${r.to}`), el('span', { class: 'tile__v' }, fmt(r.gsc))),
        el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, 'Our visits from Google, same days'), el('span', { class: 'tile__v' }, fmt(r.ours))),
      ),
      el('ul', {}, ...DISCREPANCY_REASONS.map((x) => el('li', {}, x))),
    )),
  ];
}

function indexPanel(index: Index) {
  if (!index) return panel('Index status', 'Checking how Google sees each public page…', null);
  if (!index.connected) return panel('Index status', "Google's URL Inspection didn't answer. It needs the same Search Console access as above.", null);
  return panel('Index status', `Read-only URL Inspection of public pages, checked ${index.checkedAt.slice(0, 10)}. Nothing is submitted.`, table(
    [{ label: 'Page' }, { label: 'Verdict' }, { label: 'Coverage' }, { label: 'Google canonical' }, { label: 'Last crawl' }],
    index.rows.map((r) => [r.path, r.verdict === 'PASS' ? 'Indexed' : r.verdict === 'unavailable' ? 'Unavailable' : r.verdict.toLowerCase(), r.coverage, r.googleCanonical ? shortUrl(r.googleCanonical) : '–', r.lastCrawl?.slice(0, 10) ?? '–']),
  ));
}

/* ---------- the page ---------- */

let state: { data: Data; search: Search; index: Index } | null = null;

async function show(fromForm = false, freshSearch = false) {
  if (!password) return lockScreen();
  app.replaceChildren(el('p', { class: 'note' }, 'Loading…'));
  let data: Data;
  try {
    data = await load();
    pw.set(password);
  } catch (e) {
    if (e instanceof Locked) {
      pw.set('');
      password = '';
      return lockScreen(fromForm ? "That password isn't right." : undefined);
    }
    if (e instanceof TooMany) return lockScreen('Too many tries. Wait a minute, then try again.');
    if (e instanceof NotSet) {
      pw.set('');
      password = '';
      return lockScreen('No password is set on the server. In Cloudflare, add a Secret named STATS_PASSWORD to the keyring-sync Worker.');
    }
    const retry = el('button', { type: 'button', class: 'btn' }, 'Try again');
    retry.addEventListener('click', () => void show());
    app.replaceChildren(el('h1', {}, 'Keyring in numbers'), el('p', { class: 'note' }, "Couldn't load the numbers just now."), retry);
    return;
  }
  // Our counts first; Google arrives when it's ready (it can be slow).
  state = { data, search: null, index: null };
  render();
  const search = await loadJson<NonNullable<Search>>(`/api/search${freshSearch ? '?fresh=1' : ''}`);
  state = { ...state, search };
  render();
  if (search?.connected) {
    const index = await loadJson<NonNullable<Index>>('/api/search-index');
    state = { ...state, index: index ?? { connected: false, reason: 'error' } };
    render();
  }
}

function render() {
  if (!state) return;
  const { data, search, index } = state;
  const now = new Date();
  const config = data.config ?? EMPTY_CONFIG;
  const notes = config.annotations;
  const snap = snapshot(data, now, periodId);
  const { c, p, S, cmp } = snap;
  const counted = !isNoCount();
  const targets: TargetProgress[] = computeTargets(data, search, now);
  const list = observe({ snap, search, config, deviceCounted: counted, targets });
  const gsc = search && search.connected ? search : null;
  const vs = p.id === 'today' ? 'all of yesterday' : p.id === 'yesterday' ? 'the day before' : p.prevFrom ? `previous ${p.label.replace('Last ', '')}` : '';
  // Charts: the period itself, but never fewer than 30 days so the shape is visible.
  const chartFrom = p.id === 'all' ? c.start : [p.from, addDays(c.today, -29)].sort()[0]! < c.start ? c.start : [p.from, addDays(c.today, -29)].sort()[0]!;
  const chartDays = dayList(chartFrom, c.today);
  const allDays = dayList(c.start, c.today);
  const avgFor = (names: string[]) => {
    const full = rolling7(c.series(names, allDays));
    return chartDays.map((d) => full[allDays.indexOf(d)] ?? null);
  };

  /* Top bar */
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Period' });
  for (const id of PERIOD_CHOICES) {
    const b = el('button', { type: 'button', 'aria-pressed': String(id === periodId) }, ({ today: 'Today', yesterday: 'Yesterday', d7: '7 days', d14: '14 days', d30: '30 days', d90: '90 days', all: 'All' } as Record<string, string>)[id]!);
    b.addEventListener('click', () => {
      periodId = id;
      try { sessionStorage.setItem(PERIOD_KEY, id); } catch { /* fine */ }
      render();
    });
    seg.append(b);
  }
  const reportInput = () => ({ data, search, index, deviceCounted: counted, targets, focus: periodId });
  const save = (text: string, type: string, name: string) => {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const stamp = c.today;
  const dl = el('button', { type: 'button', class: 'btn btn--primary' }, 'Download report');
  dl.addEventListener('click', () => save(report(reportInput()), 'text/markdown', `keyring-growth-report-${stamp}.md`));
  const copy = el('button', { type: 'button', class: 'btn' }, 'Copy report');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(report(reportInput()));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = "Couldn't copy: use Download";
    }
    setTimeout(() => (copy.textContent = 'Copy report'), 3000);
  });
  const more = el('details', { class: 'more-exports' }, el('summary', { class: 'link small' }, 'More exports'));
  const json = el('button', { type: 'button', class: 'btn' }, 'JSON (everything)');
  json.addEventListener('click', () => save(exportJson(reportInput()), 'application/json', `keyring-stats-${stamp}.json`));
  const csv = el('button', { type: 'button', class: 'btn' }, 'CSV (daily counts)');
  csv.addEventListener('click', () => save(countsCsv(data, now), 'text/csv', `keyring-daily-counts-${stamp}.csv`));
  more.append(el('div', { class: 'stats__actions' }, json, csv));

  /* This device */
  const me = el('div', { class: 'me' });
  const drawMe = () => {
    const off = isNoCount();
    const btn = el('button', { type: 'button', class: 'btn' }, off ? 'Count this device again' : "Don't count this device");
    btn.addEventListener('click', () => {
      setNoCount(!off);
      render();
    });
    me.replaceChildren(
      el('span', { class: `dot ${off ? 'dot--ok' : 'dot--warn'}`, 'aria-hidden': 'true' }),
      el('span', {}, off ? 'This browser is not counted.' : 'This browser is counted, so your own visits are included.'),
      btn,
    );
  };
  drawMe();

  const periodNote = p.unavailable
    ? p.unavailable
    : `${p.label}: ${p.from === p.to ? p.from : `${p.from} to ${p.to}`}${p.prevFrom ? `, compared with ${p.prevFrom === p.prevTo ? p.prevFrom : `${p.prevFrom} to ${p.prevTo}`}` : ''}. ${p.partial && p.id === 'today' ? `Today is partial (${Math.round((now.getTime() - Date.parse(c.today + 'T00:00:00Z')) / 864_000)}% of the UTC day so far). ` : ''}${p.coverage < 1 ? `Counting began ${c.start}, so only ${Math.round(p.coverage * 100)}% of these days have data. ` : ''}${PERIOD_NOTES.utc}`;

  /* Overview */
  const pk = peaks((d) => c.at(SETS.arrived, d), c.start, c.today);
  const overview = section('overview', 'Overview', '',
    el('div', { class: 'tiles' },
      tile('Outside visits', cmp(SETS.arrived), vs),
      tile('Public page views', cmp(SETS.pageViews), vs),
      ...PRODUCTS.map((pr) => tile(`${pr.name}: ${pr.primary.label.toLowerCase()}`, cmp(pr.primary.events), vs)),
      tile('Split join events', cmp(SETS.joins), vs),
      gsc ? el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, 'Google clicks, 28 days'), el('span', { class: 'tile__v' }, fmt(gsc.totals.clicks)), el('span', { class: 'tile__d' }, `${fmt(gsc.totals.impressions)} impressions (Search Console)`)) : null,
    ),
    el('div', { class: 'panels' },
      dailyChart('Outside visits', `Per day (UTC). Highest day: ${pk.bestDay ? `${shortDate(pk.bestDay.day)}, ${fmt(pk.bestDay.n)}` : 'none yet'}. Highest complete week: ${pk.bestWeek ? `w/c ${shortDate(pk.bestWeek.start)}, ${fmt(pk.bestWeek.total)}` : 'none yet'}.`, c.series(SETS.arrived, chartDays), chartDays, notes, avgFor(SETS.arrived)),
      dailyChart('Meaningful actions', 'Groups created plus QR codes downloaded or copied, per day', c.series(['group_created', ...SETS.qrExports], chartDays), chartDays, notes, avgFor(['group_created', ...SETS.qrExports])),
    ),
    panel('What to look at', 'Automatic and deliberately cautious. Separate counts are described as separate counts; small samples are marked.', insightList(list)),
  );

  /* Acquisition */
  const outside = S(SETS.arrived) ?? 0;
  const kinds = Object.keys(SOURCE_KINDS) as SourceKind[];
  const pages = Object.keys(PAGES);
  const crossMeasured = c.sinceOf('arrived_to:direct.home') !== null;
  const acquisition = section('acquisition', 'Acquisition',
    'Outside visits are counted once when someone arrives from another site, a link, an app or a bookmark. Only the kind of site is kept, never its address. No referrer at all is "direct or unknown", not "returning".',
    el('div', { class: 'panels' },
      panel('By kind of source', `${p.label}, with share of outside visits`, table([{ label: 'Kind' }, { label: 'Visits', num: true }, { label: 'Before', num: true }, { label: 'Change' }, { label: 'Share', num: true }], kinds.map((k) => {
        const x = cmp(SOURCE_KINDS[k].map((s) => `arrived:${s}`));
        return [KIND_LABELS[k], x.now, x.before, chg(x), share(x.now ?? 0, outside)];
      }))),
      panel('By source', '', table([{ label: 'Source' }, { label: 'Visits', num: true }, { label: 'Before', num: true }, { label: 'Share', num: true }], (VARIANTS.arrived as readonly string[]).map((s) => ({ s, x: cmp([`arrived:${s}`]) })).filter(({ x }) => x.now || x.before).sort((a, b) => (b.x.now ?? 0) - (a.x.now ?? 0)).map(({ s, x }) => [SOURCE_LABELS[s] ?? s, x.now, x.before, share(x.now ?? 0, outside)]), 'No outside visits in this period.')),
    ),
    panel('Source by first page', crossMeasured ? 'Which kinds of source bring visitors to which page.' : 'Not measured yet: starts when the updated site is live. Older totals by first page are below.', crossMeasured ? table(
      [{ label: 'First page' }, ...kinds.map((k) => ({ label: KIND_LABELS[k], num: true })), { label: 'Total', num: true }],
      pages.map((pg) => {
        const vals = kinds.map((k) => S([`arrived_to:${k}.${pg}`]) ?? 0);
        return [pageTitle(pg), ...vals, vals.reduce((a, b) => a + b, 0)] as (string | number)[];
      }).filter((r) => (r[r.length - 1] as number) > 0),
      'No landings in this period.',
    ) : null),
    panel('First page of each visit', 'All sources, and how many came from search engines or AI assistants', table(
      [{ label: 'Page' }, { label: 'Path' }, { label: 'Visits', num: true }, { label: 'From search or AI', num: true }, { label: 'Before', num: true }],
      pages.map((pg) => ({ pg, k: cmp([`landed:${pg}`]) })).filter(({ k }) => k.now || k.before).sort((a, b) => (b.k.now ?? 0) - (a.k.now ?? 0)).map(({ pg, k }) => [pageTitle(pg), pageLabel(pg), k.now, S([`search_landing:${pg}`]), k.before]),
    )),
    panel('Campaigns', 'Links tagged with an allowlisted utm_campaign label. Unlisted labels count as "other" and are never stored.', c.sinceOf('campaign:other') ? hbars((VARIANTS.campaign as readonly string[]).map((x) => ({ label: x, n: S([`campaign:${x}`]) }))) : el('p', { class: 'panel__sub' }, 'Not measured yet.')),
  );

  /* Organic search */
  const google = section('search', 'Organic search', '', ...(gsc ? searchSection(gsc, index, notes, config.thresholds.minImpressions, snap) : [searchSetup(search, () => void show(false, true))]));

  /* Product discovery */
  const live = TOOLS.filter((t) => t.status === 'live');
  const hv = S(['home_view']) ?? 0;
  const discovery = section('discovery', 'Product discovery', 'Ratios here are of separate totals, not conversion rates of the same people.',
    el('div', { class: 'tiles' },
      tile('Homepage views', cmp(['home_view']), vs),
      ...live.map((t) => tile(`${t.name} opened from a tag or guide button`, cmp([`tool_open:${t.id}`]), vs)),
      tile('Feedback form opened', cmp(['feedback_click', 'suggest_click']), vs),
    ),
    el('div', { class: 'panels' },
      panel('Links to tools, by where they were clicked', c.sinceOf('tool_from:split.header') ? '' : 'Not measured yet.', c.sinceOf('tool_from:split.header') ? table([{ label: 'Placement' }, ...live.map((t) => ({ label: t.name, num: true }))], PLACEMENTS.map((pl) => [PLACEMENT_LABELS[pl], ...live.map((t) => S([`tool_from:${t.id}.${pl}`]))])) : null),
      panel('Homepage tag clicks per homepage view', 'Aggregate event ratio', hbars(live.map((t) => ({ label: t.name, n: hv ? Math.round(((S([`tool_open:${t.id}`]) ?? 0) / hv) * 100) / 100 : 0 })))),
      panel('Guide views', '', hbars((VARIANTS.guide_view as readonly string[]).map((g) => ({ label: pageTitle(g), n: S([`guide_view:${g}`]) })).sort((a, b) => (b.n ?? 0) - (a.n ?? 0)))),
    ),
    el('p', { class: 'note' }, 'The homepage search box was removed on 7 December 2026, so searches with no result only has older data. There is no share-Keyring button, so product shares are not available.'),
  );

  /* Product usage */
  const usage = section('usage', 'Product usage', 'From the product registry (src/analytics/products.ts). Each tool: page views, its one meaningful action, then the rest.',
    ...PRODUCTS.map((pr) => el('div', { class: 'stack' },
      el('h3', {}, `${pr.name} `, el('span', { class: 'note' }, pr.page)),
      el('div', { class: 'tiles' }, tile('Page views', cmp(pr.views), vs), tile(pr.primary.label, cmp(pr.primary.events), vs)),
      el('div', { class: 'panels' },
        dailyChart(pr.primary.label, 'Per day', c.series(pr.primary.events, chartDays), chartDays, notes),
        panel('Other actions', p.label, table([{ label: 'Action' }, { label: 'Count', num: true }, { label: 'Before', num: true }, { label: 'Change' }], pr.secondary.map((a) => {
          const k = cmp(a.events);
          return [el('span', { title: a.note ?? '' }, a.label), k.now, k.before, chg(k)];
        }))),
      ),
      pr.demo.length ? el('p', { class: 'note' }, `Demo events are excluded above: ${pr.demo.join(', ')}.`) : null,
    )),
    el('div', { class: 'panels' },
      panel('Split: group sizes', 'People in a group when created', hbars((VARIANTS.group_size as readonly string[]).map((v) => ({ label: v, n: S([`group_size:${v}`]) })))),
      panel('Split: groups reopened, by age', '', hbars((VARIANTS.open_age as readonly string[]).map((v) => ({ label: ({ today: 'Same day', '1-7d': '1 to 7 days', '8-30d': '8 to 30 days' } as Record<string, string>)[v] ?? v, n: S([`open_age:${v}`]) })))),
      panel('QR: by type', 'Chosen / page loads that made one / downloads', table([{ label: 'Type' }, { label: 'Chosen', num: true }, { label: 'Made', num: true }, { label: 'Downloads', num: true }], (VARIANTS.qr_mode as readonly string[]).map((k) => [k, S([`qr_mode:${k}`]), S([`qr_made:${k}`]), S([`qr_kind:${k}`])]))),
    ),
  );

  /* Sharing */
  const sharing = section('sharing', 'Sharing', 'A completed share sheet means the phone reported a share; it can\'t tell us a message was sent. Copies count only once the link reached the clipboard.',
    panel('Split invites and joins', p.label, table([{ label: 'Action' }, { label: 'Count', num: true }, { label: 'Before', num: true }, { label: 'Change' }], ([
      ['Invite sheet opened', ['invite_opened']], ['Share sheet opened', ['invite_shared']], ['Share sheet completed', ['invite_share_done']], ['Group link copied', ['invite_copied']],
      ['Reminder sent or copied', ['remind_sent']], ['Wrap-up copied', ['wrapup_copied']], ['Group link opens (server)', ['group_opened']], ['Join screen views', ['join_view']], ['Join events', SETS.joins],
    ] as [string, string[]][]).map(([l, n]) => {
      const k = cmp(n);
      return [l, k.now, k.before, chg(k)];
    }))),
  );

  /* Upcoming demand */
  const exposure = S(['next_seen']);
  const totalWant = S(SETS.wants) ?? 0;
  const demand = section('demand', 'Upcoming product demand', `"I want this" taps on coming-soon tools. Taps, not unique people or validated demand. The list was seen ${exposure === null ? '(not measured yet)' : `${fmt(exposure)} times`} in this period.`,
    el('div', { class: 'panels' },
      panel('Taps by tool', p.label, table([{ label: 'Tool' }, { label: 'Taps', num: true }, { label: 'Before', num: true }, { label: 'Share', num: true }, { label: 'Per list view', num: true }], (VARIANTS.tool_want as readonly string[]).map((t) => {
        const k = cmp([`tool_want:${t}`]);
        return [toolName(t), k.now, k.before, share(k.now ?? 0, totalWant), exposure ? ((k.now ?? 0) / exposure).toFixed(2) : '–'];
      }).sort((a, b) => (b[1] as number) - (a[1] as number)))),
      dailyChart('All taps', 'Per day', c.series(SETS.wants, chartDays), chartDays, notes),
    ),
    panel('Weekly taps', 'Monday to Sunday', table([{ label: 'Week' }, { label: 'All', num: true }, ...(VARIANTS.tool_want as readonly string[]).map((t) => ({ label: toolName(t), num: true }))], weeks((d) => c.at(SETS.wants, d), c.start, c.today).slice(-8).map((w) => [w.label + (w.partial ? ' (partial)' : ''), w.total, ...(VARIANTS.tool_want as readonly string[]).map((t) => c.sum([`tool_want:${t}`], w.start < c.start ? c.start : w.start, w.end > c.today ? c.today : w.end))]))),
  );

  /* Reliability */
  const reliability = section('reliability', 'Reliability', 'Fixed error categories only. No error message, content or address is ever sent.',
    el('div', { class: 'panels' }, ...PRODUCTS.map((pr) => panel(pr.name, p.label, table([{ label: 'Problem' }, { label: 'Count', num: true }, { label: 'Before', num: true }], pr.errors.flatMap((e) => {
      const k = cmp(e.events);
      const rows: (string | number | null)[][] = [[e.label, k.now, k.before]];
      if (e.events.length > 1) for (const n of e.events) rows.push([`  ${eventLabel(n).split(': ').pop()}`, S([n]), null]);
      return rows;
    }))))),
  );

  /* Targets */
  const targetsSec = section('targets', 'Growth targets', 'Working targets, not forecasts. The black mark is where a straight line would be by now. Set in the private STATS_CONFIG setting (see docs/stats.md).',
    targets.length
      ? el('div', { class: 'panels' }, ...targets.map((t) => {
          const fill = el('div', { class: 'progress__fill' });
          fill.style.width = `${Math.min(100, t.progress ?? 0)}%`;
          const bar = el('div', { class: 'progress', role: 'img', 'aria-label': `${fmt(t.current)} of ${fmt(t.target.target)}` }, fill);
          if (t.linearPace !== null) {
            const mark = el('div', { class: 'progress__pace' });
            mark.style.left = `${Math.min(100, (t.linearPace / t.target.target) * 100)}%`;
            bar.append(mark);
          }
          return el('section', { class: 'panel goal' },
            el('div', { class: 'goal__head' }, el('span', {}, t.label), el('span', {}, `${fmt(t.current)} / ${fmt(t.target.target)}`)),
            bar,
            el('p', { class: 'goal__meta' }, `${TARGET_METRICS[t.target.metric]}. ${t.target.from} to ${t.target.to}. ${t.status === 'in progress' ? `${fmt(t.remaining)} to go, ${t.progress === null ? '–' : `${Math.round(t.progress)}%`} done; straight-line pace ${fmt(t.linearPace)}.` : t.status === 'ended' ? `Ended: ${t.progress === null ? '–' : `${Math.round(t.progress)}%`}.` : 'Not started.'}${t.target.baseline !== undefined ? ` Baseline ${fmt(t.target.baseline)}${t.target.baselineDate ? ` on ${t.target.baselineDate}` : ''}.` : ''}`),
            el('p', { class: 'goal__meta' }, t.note),
          );
        }))
      : el('p', { class: 'panel__sub' }, 'No targets set yet. Add them to STATS_CONFIG in Cloudflare; docs/stats.md explains the format.'),
    panel('Dated notes', 'Shown as pink markers on charts. Context, not causes.', notes.length ? el('ul', { class: 'notes-list' }, ...[...notes].reverse().map((n) => el('li', {}, el('time', { datetime: n.date }, n.date), el('span', { class: 'kind-chip' }, n.kind), n.text))) : el('p', { class: 'panel__sub' }, 'None yet.')),
    data.configWarnings?.length ? el('div', { class: 'callout' }, el('b', {}, 'Settings problems'), ...data.configWarnings.map((w) => el('p', {}, w))) : null,
  );

  /* Every event (folded away) */
  const every = el('details', { class: 'panel every' },
    el('summary', {}, el('h2', {}, 'Every event and when it was first measured')),
    table(
      [{ label: 'Event' }, { label: 'Measured since' }, { label: p.label, num: true }, { label: 'Before', num: true }, { label: 'All time', num: true }],
      ALL_EVENTS.map((n) => {
        const k = cmp([n]);
        return [el('span', {}, eventLabel(n), ' ', el('code', {}, n)), c.sinceOf(n) ?? 'not yet', k.now, k.before, c.measured([n], c.start, c.today).value];
      }),
    ),
  );

  const jumps: [string, string][] = [['overview', 'Overview'], ['acquisition', 'Acquisition'], ['search', 'Organic search'], ['discovery', 'Discovery'], ['usage', 'Usage'], ['sharing', 'Sharing'], ['demand', 'Demand'], ['reliability', 'Reliability'], ['targets', 'Targets']];
  app.replaceChildren(
    el('div', { class: 'stats__bar' }, el('h1', {}, 'Keyring in numbers'), el('div', { class: 'stats__actions' }, dl, copy)),
    el('div', { class: 'stats__actions' }, seg, more),
    el('p', { class: 'note' }, periodNote),
    el('p', { class: 'note' }, `Private to Keyring. Anonymous daily totals since ${c.start}; nothing is linked to a person, phone or group. Last 24 hours isn't available: counts are daily.`),
    me,
    el('nav', { class: 'jump', 'aria-label': 'Sections' }, ...jumps.map(([id, t]) => el('a', { href: `#${id}` }, t))),
    overview, acquisition, google, discovery, usage, sharing, demand, reliability, targetsSec, every,
  );
}

void show();
