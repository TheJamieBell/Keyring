/**
 * Keyring stats, private to the owner. The server checks the password (a Worker secret);
 * this page only asks for it and keeps it for this browser tab.
 *
 * Two sources:
 *  - our own anonymous daily totals (event names per day, nothing about any person or group)
 *  - Google Search Console, read through the Worker, once it's connected
 *
 * Sections: what to look at, traffic, Google search, Split, QR and the rest, every event.
 * "Copy report for Claude" turns all of it into plain text to paste into a chat for a review.
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import '../home/home.css';
import './stats.css';
import { EVENTS, VARIANTS, VARIANT_LABELS } from '../analytics/events';
import { isNoCount, setNoCount } from '../analytics/track';
import {
  KIND_LABELS, SOURCE_LABELS, dayList, insights, measures, pageLabel, pageTitle, report, series, shortUrl, toolName,
  type Data, type Insight, type Measures, type Search, type SearchReport,
} from './insights';

const app = document.getElementById('app')!;
let range = 30;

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
const fmt = (n: number) => n.toLocaleString('en-GB');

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

async function load(days: number): Promise<Data> {
  const res = await fetch(`/api/stats?days=${days}`, { headers: { 'X-Stats-Password': password }, cache: 'no-store' });
  if (res.status === 401) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw body.error === 'not_configured' ? new NotSet() : new Locked();
  }
  if (res.status === 429) throw new TooMany();
  if (!res.ok) throw new Error('failed');
  return res.json();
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

/** Daily bars for one measure. One colour, a tooltip per bar, max labelled. */
function dailyChart(title: string, sub: string, values: number[], days: string[]) {
  const W = 560, H = 160, padL = 28, padB = 22, padT = 8;
  const max = Math.max(1, ...values);
  // Round the top of the axis so the halfway line is a whole number.
  const nice = max <= 1 ? 1 : max <= 10 ? Math.ceil(max / 2) * 2 : Math.ceil(max / 10) * 10;
  const bw = (W - padL) / values.length;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}: ${values.reduce((a, b) => a + b, 0)} in total` });
  for (const f of nice >= 4 ? [0, 0.5, 1] : [0, 1]) {
    const y = padT + (H - padT - padB) * (1 - f);
    svg.append(svgEl('line', { x1: padL, x2: W, y1: y, y2: y, class: 'gridline' }));
    const t = svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end' });
    t.textContent = fmt(Math.round(nice * f));
    svg.append(t);
  }
  const tip = el('div', { class: 'tip', hidden: '' });
  values.forEach((v, i) => {
    const h = ((H - padT - padB) * v) / nice;
    const x = padL + i * bw + 1;
    const w = Math.max(1, bw - 2);
    const hit = svgEl('rect', { x: padL + i * bw, y: padT, width: bw, height: H - padT - padB, class: 'hit' });
    const bar = svgEl('rect', { x, y: H - padB - h, width: w, height: Math.max(h, v ? 2 : 0), rx: Math.min(4, w / 2), class: 'bar' });
    const label = `${new Date(days[i] + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${fmt(v)}`;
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
  });
  // First and last date on the axis
  for (const [i, anchor] of [[0, 'start'], [values.length - 1, 'end']] as const) {
    const t = svgEl('text', { x: anchor === 'start' ? padL : W, y: H - 6, 'text-anchor': anchor });
    t.textContent = new Date(days[i]! + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    svg.append(t);
  }
  return el('section', { class: 'panel' }, el('h3', {}, title), el('p', { class: 'panel__sub' }, sub), el('div', { class: 'chart' }, svg, tip));
}

/** "% of the step before". Hidden when it would pass 100% (later steps can repeat, e.g. many costs per group). */
function stepPct(prev: number, n: number) {
  if (!prev || n > prev) return null;
  return el('span', { class: 'hbar__pct' }, ` ${Math.round((n / prev) * 100)}%`);
}

/** Horizontal bars for a list of labelled totals; optional step-to-step % (for funnels). */
function hbars(rows: { label: string; n: number }[], asFunnel = false) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return el(
    'div',
    { class: 'hbars' },
    ...rows.map((r, i) => {
      const fill = el('div', { class: 'hbar__fill' });
      fill.style.width = `${(r.n / max) * 100}%`;
      return el(
        'div',
        { class: 'hbar' },
        el('span', { class: 'hbar__label', title: r.label }, r.label),
        el('div', { class: 'hbar__track' }, fill),
        el('span', { class: 'hbar__n' }, fmt(r.n), asFunnel && i > 0 ? stepPct(rows[i - 1]!.n, r.n) : null),
      );
    }),
  );
}

function panel(title: string, sub: string, body: Node) {
  return el('section', { class: 'panel' }, el('h3', {}, title), sub ? el('p', { class: 'panel__sub' }, sub) : null, body);
}

async function loadSearch(fresh = false): Promise<Search> {
  try {
    const res = await fetch(`/api/search${fresh ? '?fresh=1' : ''}`, { headers: { 'X-Stats-Password': password }, cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as Search;
  } catch {
    return null;
  }
}

/* ---------- small pieces ---------- */

function tile(label: string, now: number, before: number | null, opts: { vs?: string; format?: (n: number) => string; lowerIsBetter?: boolean } = {}) {
  const f = opts.format ?? fmt;
  let delta = '';
  if (before !== null) {
    const vs = opts.vs ?? `previous ${range} days`;
    if (opts.lowerIsBetter) {
      // Positions: 1 is the top of Google, so going down in number is going up the page.
      const d = before - now;
      delta = !before || !now ? 'No earlier position' : Math.abs(d) < 0.05 ? 'No change' : `${d > 0 ? 'Up' : 'Down'} ${f(Math.abs(d))} places vs ${vs}`;
    } else {
      delta = before === 0 && now === 0 ? 'No change' : before === 0 ? `New (none in the ${vs})` : `${now >= before ? '+' : '−'}${f(Math.abs(now - before))} vs ${vs}`;
    }
  }
  return el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, label), el('span', { class: 'tile__v' }, f(now)), delta ? el('span', { class: 'tile__d' }, delta) : null);
}

function section(id: string, title: string, intro: string, ...kids: Kid[]) {
  return el('section', { class: 'sec', id, 'aria-labelledby': `${id}-h` }, el('h2', { id: `${id}-h` }, title), intro ? el('p', { class: 'note' }, intro) : null, ...kids);
}

function table(cols: { label: string; num?: boolean }[], rows: (string | number | Node)[][], empty = 'Nothing yet.') {
  if (!rows.length) return el('p', { class: 'panel__sub' }, empty);
  return el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el('thead', {}, el('tr', {}, ...cols.map((c) => el('th', c.num ? { class: 'num' } : {}, c.label)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v, i) => el('td', cols[i]?.num ? { class: 'num' } : {}, typeof v === 'number' ? fmt(v) : v))))),
    ),
  );
}

const LEVEL_TEXT: Record<Insight['level'], string> = { act: 'Do', watch: 'Watch', good: 'Working' };
function insightList(list: Insight[]) {
  if (!list.length) return el('p', { class: 'panel__sub' }, 'Nothing stands out yet.');
  return el(
    'ul',
    { class: 'insights' },
    ...list.map((i) => el('li', { class: `insight insight--${i.level}` }, el('span', { class: 'insight__tag' }, LEVEL_TEXT[i.level]), el('div', {}, el('b', {}, i.title), el('p', {}, i.detail)))),
  );
}

/* ---------- Google Search section ---------- */

const pctText = (x: number) => `${(x * 100).toFixed(1)}%`;
const posText = (x: number) => (x ? x.toFixed(1) : '–');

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
    el('p', { class: 'panel__sub' }, "This shows the searches Keyring appears for, its position and clicks, right here and in the report. It's read-only, and takes about 10 minutes once. Use the same personal Google account that owns Search Console."),
    status,
    el(
      'ol',
      { class: 'steps' },
      el('li', {}, 'Go to ', el('b', {}, 'console.cloud.google.com'), ' and create a project, e.g. "keyring-stats".'),
      el('li', {}, 'In ', el('b', {}, 'APIs & Services, Library'), ', find ', el('b', {}, 'Google Search Console API'), ' and press Enable.'),
      el('li', {}, 'In ', el('b', {}, 'IAM & Admin, Service accounts'), ', create one called "keyring-stats" (skip the optional roles). Open it, go to ', el('b', {}, 'Keys, Add key, Create new key, JSON'), '. A file downloads.'),
      el('li', {}, 'In ', el('b', {}, 'Search Console, Settings, Users and permissions'), ', add the service account\'s email (it ends in iam.gserviceaccount.com) with ', el('b', {}, 'Restricted'), ' permission.'),
      el('li', {}, 'In ', el('b', {}, 'Cloudflare, keyring-sync, Settings, Variables and Secrets'), ', add a ', el('b', {}, 'Secret'), ' named ', el('code', {}, 'GSC_SERVICE_ACCOUNT'), ' and paste the whole downloaded file as its value. Then delete the file from your computer.'),
      el('li', {}, 'Come back here and press Check again.'),
    ),
    retry,
  );
}

function searchSection(s: SearchReport) {
  const t = s.totals, p = s.prevTotals;
  const vs = 'previous 28 days';
  // Every day of the period, with zeros where Google has no row.
  const days = dayList(s.from, s.to);
  const byDay = new Map(s.daily.map((d) => [d.date, d]));
  const queries = [...s.queries].sort((a, b) => b.impressions - a.impressions);
  const near = queries.filter((q) => q.position >= 8 && q.position <= 20);
  const qRow = (q: SearchReport['queries'][number]) => [
    q.query,
    shortUrl(q.page),
    q.impressions,
    q.clicks,
    pctText(q.ctr),
    posText(q.position),
    q.prevPosition === null ? 'New' : `${posText(q.prevPosition)}${q.prevPosition - q.position >= 1 ? ' ↑' : q.position - q.prevPosition >= 1 ? ' ↓' : ''}`,
  ];
  const qCols = [{ label: 'Search' }, { label: 'Page' }, { label: 'Shown', num: true }, { label: 'Clicks', num: true }, { label: 'CTR', num: true }, { label: 'Position', num: true }, { label: 'Before', num: true }];
  return [
    el('p', { class: 'note' }, `${s.site}, 28 days from ${s.from} to ${s.to}. Google's numbers run about two days behind. Updated every few hours.`),
    el(
      'div',
      { class: 'tiles' },
      tile('Shown in Google (impressions)', t.impressions, p.impressions, { vs }),
      tile('Clicks from Google', t.clicks, p.clicks, { vs }),
      tile('Click rate', t.ctr, p.ctr, { vs, format: (x) => pctText(x) }),
      tile('Average position', t.position, p.position, { vs, format: (x) => posText(x), lowerIsBetter: true }),
    ),
    el(
      'div',
      { class: 'panels' },
      dailyChart('Shown in Google', 'Impressions per day', days.map((d) => byDay.get(d)?.impressions ?? 0), days),
      dailyChart('Clicks from Google', 'Per day', days.map((d) => byDay.get(d)?.clicks ?? 0), days),
    ),
    panel('Searches that show Keyring', 'Top 30 by impressions, with the page Google chose. "Before" is the position in the previous 28 days.', table(qCols, queries.slice(0, 30).map(qRow), 'No searches yet. New sites can take a few weeks to appear.')),
    near.length ? panel('Nearly on page one', 'Positions 8 to 20: the quickest wins. Strengthen these pages for these searches.', table(qCols, near.slice(0, 15).map(qRow))) : null,
    el(
      'div',
      { class: 'panels' },
      panel('Pages in Google', '', table(
        [{ label: 'Page' }, { label: 'Shown', num: true }, { label: 'Clicks', num: true }, { label: 'Position', num: true }, { label: 'Before', num: true }],
        [...s.pages].sort((a, b) => b.impressions - a.impressions).map((pg) => [shortUrl(pg.page), pg.impressions, pg.clicks, posText(pg.position), pg.prevImpressions]),
      )),
      panel('Where searchers are', 'Countries and devices, by impressions', el(
        'div',
        { class: 'stack' },
        hbars(s.countries.map((c) => ({ label: c.country.toUpperCase(), n: c.impressions }))),
        hbars(s.devices.map((d) => ({ label: d.device.charAt(0) + d.device.slice(1).toLowerCase(), n: d.impressions }))),
      )),
    ),
  ];
}

/* ---------- the page ---------- */

let lastReport = '';

async function show(fromForm = false, freshSearch = false) {
  if (!password) return lockScreen();
  app.replaceChildren(el('p', { class: 'note' }, 'Loading…'));
  let data: Data;
  let search: Search;
  try {
    [data, search] = await Promise.all([load(range * 2), loadSearch(freshSearch)]);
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
  render(data, search);
}

function render(data: Data, search: Search) {
  const m: Measures = measures(data, range);
  const { S, B, now } = m;
  const counted = !isNoCount();
  const list = insights(m, search, counted);
  lastReport = report(m, range, search, list, counted);

  /* Top bar: period, report */
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Period' });
  for (const r of [7, 30, 90]) {
    const b = el('button', { type: 'button', 'aria-pressed': String(r === range) }, `${r} days`);
    b.addEventListener('click', () => {
      range = r;
      void show();
    });
    seg.append(b);
  }
  const copy = el('button', { type: 'button', class: 'btn btn--primary' }, 'Copy report for Claude');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastReport);
      copy.textContent = 'Copied. Paste it into Claude';
    } catch {
      copy.textContent = "Couldn't copy: use Download";
    }
    setTimeout(() => (copy.textContent = 'Copy report for Claude'), 3000);
  });
  const download = el('button', { type: 'button', class: 'btn' }, 'Download');
  download.addEventListener('click', () => {
    const a = el('a', { href: URL.createObjectURL(new Blob([lastReport], { type: 'text/markdown' })), download: `keyring-stats-${now[now.length - 1]}.md` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* This device */
  const me = el('div', { class: 'me' });
  const drawMe = () => {
    const off = isNoCount();
    const btn = el('button', { type: 'button', class: 'btn' }, off ? 'Count this device again' : "Don't count this device");
    btn.addEventListener('click', () => {
      setNoCount(!off);
      drawMe();
    });
    me.replaceChildren(
      el('span', { class: `dot ${off ? 'dot--ok' : 'dot--warn'}`, 'aria-hidden': 'true' }),
      el('span', {}, off ? 'This device is not counted.' : 'This device is counted, so your own visits are included.'),
      btn,
    );
  };
  drawMe();

  /* Traffic */
  const outside = S(m.arrivedAll);
  const kindRows = m.kinds.filter((k) => k.n || k.before).sort((a, b) => b.n - a.n);
  const srcRows = m.sources.filter((s) => s.n || s.before).sort((a, b) => b.n - a.n);
  const traffic = section(
    'traffic',
    'Traffic',
    'Visits from outside: counted once when someone arrives from another site, a link or a bookmark. Only the kind of site is recorded (like "Google" or "Reddit"), never the address. Moving between Keyring pages, reloads and group links don\'t count.',
    el(
      'div',
      { class: 'tiles' },
      tile('Visits from outside', outside, B(m.arrivedAll)),
      tile('From search engines', S(m.searchNames), B(m.searchNames)),
      tile('From Google', S(['arrived:google']), B(['arrived:google'])),
      tile('From AI assistants', S(m.aiNames), B(m.aiNames)),
      tile('Page views', S(m.viewNames), B(m.viewNames)),
    ),
    el(
      'div',
      { class: 'panels' },
      dailyChart('Visits from outside', 'Per day, all sources', series(data, m.arrivedAll, now), now),
      dailyChart('From search engines and AI', 'Per day', series(data, [...m.searchNames, ...m.aiNames], now), now),
      panel('By kind of source', '', kindRows.length ? hbars(kindRows.map((k) => ({ label: KIND_LABELS[k.kind], n: k.n }))) : el('p', { class: 'panel__sub' }, 'No visits from outside yet.')),
      panel('By source', '', table([{ label: 'Source' }, { label: `${range} days`, num: true }, { label: 'Before', num: true }], srcRows.map((s) => [SOURCE_LABELS[s.source] ?? s.source, s.n, s.before]), 'No visits from outside yet.')),
    ),
    panel('First page of each visit', 'Which pages people land on, and how many of those came from search engines or AI assistants.', table(
      [{ label: 'Page' }, { label: 'Path' }, { label: 'Visits', num: true }, { label: 'From search/AI', num: true }, { label: 'Before', num: true }],
      [...m.landings].sort((a, b) => b.n - a.n || a.page.localeCompare(b.page)).map((l) => [pageTitle(l.page), pageLabel(l.page), l.n, l.search, l.before]),
    )),
    el('p', { class: 'note' }, 'Tag links you share so they show up by name: add ?utm_source=email, reddit, hn, producthunt, linkedin and so on to any keyring.site link.'),
  );

  /* Google Search */
  const google = section(
    'google',
    'Google Search',
    '',
    ...(search && search.connected ? searchSection(search) : [searchSetup(search, () => void show(false, true))]),
  );

  /* Split */
  const funnel = hbars(
    [
      { label: 'Create screen views', n: S(['split_create_view']) },
      { label: 'Groups created', n: S(['group_created']) },
      { label: 'Join screen views', n: S(['join_view']) },
      { label: 'People joined', n: S(m.JOINED) },
      { label: 'Costs added', n: S(m.COSTS) },
      { label: 'Payments recorded', n: S(['payment_recorded']) },
      { label: 'Groups all square', n: S(['all_square']) },
    ],
    true,
  );
  const variantRows = (k: keyof typeof VARIANTS, label: (v: string) => string = (v) => v) =>
    (VARIANTS[k] as readonly string[]).map((v) => ({ label: label(v), n: S([`${k}:${v}`]) }));
  const split = section(
    'split',
    'Split',
    '',
    el(
      'div',
      { class: 'tiles' },
      tile('Groups created', S(['group_created']), B(['group_created'])),
      tile('Groups opened', S(['group_opened']), B(['group_opened'])),
      tile('People joined', S(m.JOINED), B(m.JOINED)),
      tile('Costs added', S(m.COSTS), B(m.COSTS)),
      tile('Payments recorded', S(['payment_recorded']), B(['payment_recorded'])),
      tile('Groups all square', S(['all_square']), B(['all_square'])),
    ),
    el(
      'div',
      { class: 'panels' },
      dailyChart('Groups created', 'New Split groups per day', series(data, ['group_created'], now), now),
      panel('From opening Split to paid back', 'Totals for the period, with % of the step before.', funnel),
      panel('Group sizes', 'People in a group when it was created', hbars(variantRows('group_size'))),
      panel('Are groups still used later?', 'Age of the group each time one was reopened', hbars(variantRows('open_age', (v) => ({ today: 'Same day', '1-7d': '1 to 7 days old', '8-30d': '8 to 30 days old' })[v] ?? v))),
      panel('How costs get added', '', hbars([{ label: 'Quick add', n: S(['cost_added_quick']) }, { label: 'Form', n: S(['cost_added_form']) }, { label: 'Edited later', n: S(['cost_edited']) }, { label: 'Deleted', n: S(['cost_deleted']) }, { label: 'Delete undone', n: S(['cost_undo']) }])),
      panel('Features used', '', hbars(['invite_shared', 'invite_copied', 'remind_sent', 'breakdown_opened', 'cost_page_opened', 'all_costs_opened', 'activity_opened', 'wrapup_opened', 'payments_opened', 'person_added', 'switch_person', 'return_visit'].map((n) => ({ label: EVENTS[n as keyof typeof EVENTS], n: S([n]) })).sort((a, b) => b.n - a.n))),
    ),
  );

  /* QR, homepage, guides, health */
  const more = section(
    'more',
    'QR codes, homepage and guides',
    '',
    el(
      'div',
      { class: 'panels' },
      panel('QR codes', 'What was in a code is never sent: only that one was made', hbars([
        { label: 'QR page views', n: S(['qr_view']) },
        { label: 'Downloaded as PNG', n: S(['qr_download:png']) },
        { label: 'Downloaded as SVG', n: S(['qr_download:svg']) },
        { label: 'Copied as an image', n: S(['qr_copy']) },
        { label: 'Links', n: S(['qr_kind:link']) },
        { label: 'Wi-Fi', n: S(['qr_kind:wifi']) },
        { label: 'Text', n: S(['qr_kind:text']) },
        { label: 'Failed the scan check', n: S(['qr_scan_fail']) },
      ])),
      panel('Homepage', '', hbars([
        { label: 'Homepage views', n: S(['home_view']) },
        { label: 'Opened Split', n: S(['tool_open:split']) },
        { label: 'Opened QR codes', n: S(['tool_open:qr']) },
        { label: 'Searches with no result', n: S(['home_search_miss']) },
        { label: '"Suggest a tool" clicks', n: S(['suggest_click']) },
        { label: 'Feedback clicks', n: S(['feedback_click']) },
      ])),
      panel('Guide views', '', hbars(variantRows('guide_view', pageTitle).sort((a, b) => b.n - a.n))),
      panel('What people want next', '"I want this" on coming-soon tools', hbars(variantRows('tool_want', toolName).sort((a, b) => b.n - a.n))),
      panel('Things going wrong', 'Should stay near zero', hbars(['save_conflict', 'save_too_large', 'rate_limited', 'save_error', 'offline_seen', 'create_error', 'group_missing'].map((n) => ({ label: EVENTS[n as keyof typeof EVENTS], n: S([n]) })))),
    ),
  );

  /* Every event (folded away) */
  const names = [...Object.keys(EVENTS), ...Object.entries(VARIANTS).flatMap(([k, vs]) => (vs as readonly string[]).map((v) => `${k}:${v}`))];
  const labelOf = (n: string) => {
    if (n in EVENTS) return EVENTS[n as keyof typeof EVENTS];
    const [k, v] = n.split(':') as [keyof typeof VARIANTS, string];
    const label = k.startsWith('tool') ? toolName(v) : k === 'arrived' ? SOURCE_LABELS[v] ?? v : k === 'landed' || k === 'search_landing' || k === 'guide_view' ? pageTitle(v) : v;
    return `${VARIANT_LABELS[k]}: ${label}`;
  };
  const last7 = m.all.slice(-7);
  const every = el(
    'details',
    { class: 'panel every' },
    el('summary', {}, el('h2', {}, 'Every event')),
    table(
      [{ label: 'Event' }, { label: `Last ${range} days`, num: true }, { label: 'Last 7 days', num: true }, { label: `Previous ${range}`, num: true }],
      names.map((n) => [el('span', {}, labelOf(n), ' ', el('code', {}, n)), S([n]), m.R([n], last7), B([n])]),
    ),
  );

  app.replaceChildren(
    el(
      'div',
      { class: 'stats__bar' },
      el('h1', {}, 'Keyring in numbers'),
      el('div', { class: 'stats__actions' }, seg, copy, download),
    ),
    el('p', { class: 'note' }, `Private to Keyring. Our counts are plain daily totals from ${now[0]} to ${now[now.length - 1]} (UTC), nothing linked to a person, phone or group.`),
    me,
    el('nav', { class: 'jump', 'aria-label': 'Sections' }, ...[['look', 'What to look at'], ['traffic', 'Traffic'], ['google', 'Google Search'], ['split', 'Split'], ['more', 'QR and more']].map(([id, t]) => el('a', { href: `#${id}` }, t!))),
    section('look', 'What to look at', 'Simple rules over the numbers below. With small numbers, treat these as prompts, not verdicts. "Copy report for Claude" includes all of this for a fuller review.', insightList(list)),
    traffic,
    google,
    split,
    more,
    every,
  );
}

void show();
