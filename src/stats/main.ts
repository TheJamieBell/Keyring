/**
 * Keyring stats: anonymous daily totals, for the owner. The server checks the password
 * (a Worker secret); this page only asks for it and keeps it for this browser tab.
 * It shows only what the server counted: event names per day. Nothing about any person or group.
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import '../home/home.css';
import './stats.css';
import { EVENTS, VARIANTS, VARIANT_LABELS } from '../analytics/events';
import { TOOLS } from '../tools';
import { isNoCount, setNoCount } from '../analytics/track';

const SOURCE_LABELS: Record<string, string> = {
  email: 'Email', reddit: 'Reddit', hn: 'Hacker News', producthunt: 'Product Hunt', indiehackers: 'Indie Hackers', devto: 'dev.to',
  alternativeto: 'AlternativeTo', saashub: 'SaaSHub', x: 'X', linkedin: 'LinkedIn', facebook: 'Facebook', whatsapp: 'WhatsApp',
  qr: 'A printed QR code', other: 'Other tagged links',
};

interface Data {
  days: string[];
  counts: Record<string, Record<string, number>>;
  from: string;
  to: string;
}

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

async function load(days: number): Promise<Data> {
  const res = await fetch(`/api/stats?days=${days}`, { headers: { 'X-Stats-Password': password }, cache: 'no-store' });
  if (res.status === 401) throw new Locked();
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

function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

/** Totals for each event over a set of days. */
function sum(data: Data, names: string[], days: string[]): number {
  let t = 0;
  for (const n of names) for (const d of days) t += data.counts[n]?.[d] ?? 0;
  return t;
}
function series(data: Data, names: string[], days: string[]): number[] {
  return days.map((d) => names.reduce((a, n) => a + (data.counts[n]?.[d] ?? 0), 0));
}

/* ---------- pieces ---------- */

function tile(label: string, now: number, before: number) {
  const diff = now - before;
  const delta = before === 0 && now === 0 ? 'No change' : before === 0 ? 'New this period' : `${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))} vs previous ${range} days`;
  return el('div', { class: 'tile' }, el('span', { class: 'tile__k' }, label), el('span', { class: 'tile__v' }, fmt(now)), el('span', { class: 'tile__d' }, delta));
}

/** Daily bars for one measure. One colour, a tooltip per bar, max labelled. */
function dailyChart(title: string, sub: string, values: number[], days: string[]) {
  const W = 560, H = 160, padL = 28, padB = 22, padT = 8;
  const max = Math.max(1, ...values);
  const nice = max <= 5 ? max : Math.ceil(max / 5) * 5;
  const bw = (W - padL) / values.length;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}: ${values.reduce((a, b) => a + b, 0)} in total` });
  for (const f of [0, 0.5, 1]) {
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

/* ---------- screens ---------- */

async function show(fromForm = false) {
  if (!password) return lockScreen();
  app.replaceChildren(el('p', { class: 'note' }, 'Loading…'));
  let data: Data;
  try {
    data = await load(range * 2);
    pw.set(password);
  } catch (e) {
    if (e instanceof Locked) {
      pw.set('');
      password = '';
      return lockScreen(fromForm ? "That password isn't right." : undefined);
    }
    if (e instanceof TooMany) return lockScreen('Too many tries. Wait a minute, then try again.');
    const retry = el('button', { type: 'button', class: 'btn' }, 'Try again');
    retry.addEventListener('click', () => void show());
    app.replaceChildren(el('h1', {}, 'Keyring in numbers'), el('p', { class: 'note' }, "Couldn't load the numbers just now."), retry);
    return;
  }

  const all = dayList(data.from, data.to);
  const now = all.slice(-range);
  const before = all.slice(0, all.length - range);
  const S = (names: string[]) => sum(data, names, now);
  const B = (names: string[]) => sum(data, names, before);

  const JOINED = ['join_picked', 'join_added_self'];
  const COSTS = ['cost_added_quick', 'cost_added_form'];

  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Period' });
  for (const r of [7, 30, 90]) {
    const b = el('button', { type: 'button', 'aria-pressed': String(r === range) }, `${r} days`);
    b.addEventListener('click', () => {
      range = r;
      void show();
    });
    seg.append(b);
  }

  // "Don't count this device", for the owner's own phone and laptop.
  const me = el('section', { class: 'panel me' });
  const drawMe = () => {
    const off = isNoCount();
    const btn = el('button', { type: 'button', class: off ? 'btn' : 'btn btn--primary' }, off ? 'Count this device again' : "Don't count this device");
    btn.addEventListener('click', () => {
      setNoCount(!off);
      drawMe();
    });
    me.replaceChildren(
      el('h3', {}, off ? 'This device is not counted' : 'This device is counted'),
      el('p', { class: 'panel__sub' }, off
        ? 'Nothing you do on keyring.site in this browser is added to these totals. Do this on each phone and browser you use.'
        : "Testing Keyring yourself? Switch this off on each phone and browser you use, so the numbers only show other people. It's saved in this browser."),
      btn,
    );
  };
  drawMe();

  const tiles = el(
    'div',
    { class: 'tiles' },
    tile('Homepage views', S(['home_view']), B(['home_view'])),
    tile('Groups created', S(['group_created']), B(['group_created'])),
    tile('Groups opened', S(['group_opened']), B(['group_opened'])),
    tile('People joined', S(JOINED), B(JOINED)),
    tile('Costs added', S(COSTS), B(COSTS)),
    tile('Payments recorded', S(['payment_recorded']), B(['payment_recorded'])),
    tile('Groups all square', S(['all_square']), B(['all_square'])),
    tile('Wrap-ups copied', S(['wrapup_copied']), B(['wrapup_copied'])),
  );

  const funnel = hbars(
    [
      { label: 'Homepage views', n: S(['home_view']) },
      { label: 'Opened Split from homepage', n: S(['tool_open:split']) },
      { label: 'Create screen views', n: S(['split_create_view']) },
      { label: 'Groups created', n: S(['group_created']) },
      { label: 'Join screen views', n: S(['join_view']) },
      { label: 'People joined', n: S(JOINED) },
      { label: 'Costs added', n: S(COSTS) },
      { label: 'Payments recorded', n: S(['payment_recorded']) },
      { label: 'Groups all square', n: S(['all_square']) },
    ],
    true,
  );

  const variantRows = (k: keyof typeof VARIANTS, label: (v: string) => string = (v) => v) =>
    (VARIANTS[k] as readonly string[]).map((v) => ({ label: label(v), n: S([`${k}:${v}`]) }));
  const toolName = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;
  const want = variantRows('tool_want', toolName).sort((a, b) => b.n - a.n);

  const health = hbars(
    ['save_conflict', 'save_too_large', 'rate_limited', 'save_error', 'offline_seen', 'create_error', 'group_missing'].map((n) => ({ label: EVENTS[n as keyof typeof EVENTS], n: S([n]) })),
  );

  // Every event, for anything not charted above.
  const names = [...Object.keys(EVENTS), ...Object.entries(VARIANTS).flatMap(([k, vs]) => (vs as readonly string[]).map((v) => `${k}:${v}`))];
  const labelOf = (n: string) => {
    if (n in EVENTS) return EVENTS[n as keyof typeof EVENTS];
    const [k, v] = n.split(':') as [keyof typeof VARIANTS, string];
    return `${VARIANT_LABELS[k]}: ${k.startsWith('tool') ? toolName(v) : v}`;
  };
  const last7 = all.slice(-7);
  const table = el(
    'div',
    { class: 'table-wrap' },
    el(
      'table',
      { class: 'table' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Event'), el('th', { class: 'num' }, `Last ${range} days`), el('th', { class: 'num' }, 'Last 7 days'), el('th', { class: 'num' }, `Previous ${range}`))),
      el('tbody', {}, ...names.map((n) => el('tr', {}, el('td', {}, labelOf(n), ' ', el('code', {}, n)), el('td', { class: 'num' }, fmt(S([n]))), el('td', { class: 'num' }, fmt(sum(data, [n], last7))), el('td', { class: 'num' }, fmt(B([n])))))),
    ),
  );

  app.replaceChildren(
    el('div', { class: 'stats__bar' }, el('h1', {}, 'Keyring in numbers'), seg),
    el('p', { class: 'note' }, `Private to Keyring. These are plain daily totals from ${now[0]} to ${now[now.length - 1]} (UTC): how many times each thing happened. Nothing here is linked to a person, phone or group, and nothing from inside anyone's group is ever counted. Updated every few minutes.`),
    me,
    tiles,
    el(
      'div',
      { class: 'panels' },
      dailyChart('Groups created', 'New Split groups per day', series(data, ['group_created'], now), now),
      dailyChart('Groups opened', 'Times any group was opened on any phone', series(data, ['group_opened'], now), now),
      dailyChart('Costs added', 'Quick add and form together', series(data, COSTS, now), now),
      dailyChart('Homepage views', 'From our own count (Cloudflare has referrers)', series(data, ['home_view'], now), now),
      panel('From homepage to paid back', 'Totals for the period, with % of the step before.', funnel),
      panel('What people want next', '"I want this" on coming-soon tools', hbars(want)),
      panel('Where tagged links brought people', 'Visits from links with ?utm_source=… (only the source is counted)', hbars(variantRows('arrived', (v) => SOURCE_LABELS[v] ?? v).sort((a, b) => b.n - a.n))),
      panel('Group sizes', 'People in a group when it was created', hbars(variantRows('group_size'))),
      panel('Are groups still used later?', 'Age of the group each time one was reopened', hbars(variantRows('open_age', (v) => ({ today: 'Same day', '1-7d': '1 to 7 days old', '8-30d': '8 to 30 days old' })[v] ?? v))),
      panel('How costs get added', '', hbars([{ label: 'Quick add', n: S(['cost_added_quick']) }, { label: 'Form', n: S(['cost_added_form']) }, { label: 'Edited later', n: S(['cost_edited']) }, { label: 'Deleted', n: S(['cost_deleted']) }, { label: 'Delete undone', n: S(['cost_undo']) }])),
      panel('Features used', '', hbars(['invite_shared', 'invite_copied', 'remind_sent', 'breakdown_opened', 'cost_page_opened', 'all_costs_opened', 'activity_opened', 'wrapup_opened', 'payments_opened', 'person_added', 'switch_person', 'return_visit'].map((n) => ({ label: EVENTS[n as keyof typeof EVENTS], n: S([n]) })).sort((a, b) => b.n - a.n))),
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
      panel('Things going wrong', 'Should stay near zero', health),
    ),
    el('section', { class: 'panel' }, el('h2', {}, 'Every event'), table),
  );
}

void show();
