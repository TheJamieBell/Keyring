/**
 * Keyring homepage: renders the tool library from the registry and filters it.
 * Everything else on the page is static HTML. No storage, no network requests.
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import './home.css';
import { CATEGORIES, FEEDBACK_URL, SUGGEST_URL, TOOLS, isNew, matchesSearch, sortTools, type Tool, type ToolCategory } from '../tools';
import { ICONS } from './icons';
import { track, trackSearchMiss } from '../analytics/track';
import { trackArrival } from '../analytics/source';
import type { EventName } from '../analytics/events';

/* ---------- Tiny element helper: strings always become text nodes ---------- */
type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | undefined> = {}, ...kids: Child[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, v);
  for (const k of kids) if (k) e.append(k);
  return e;
}
/** Icons are our own static SVG strings, never user data. */
function icon(name: string, cls?: string) {
  const s = el('span', cls ? { class: cls } : {});
  s.innerHTML = ICONS[name] ?? '';
  return s;
}

/* ---------- Static bits: icons, links ---------- */
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((n) => {
  n.innerHTML = ICONS[n.dataset.icon!] ?? '';
});
document.querySelectorAll<HTMLAnchorElement>('[data-suggest]').forEach((a) => setExternal(a, SUGGEST_URL, 'suggest_click'));
document.querySelectorAll<HTMLAnchorElement>('[data-feedback]').forEach((a) => setExternal(a, FEEDBACK_URL, 'feedback_click'));
function setExternal(a: HTMLAnchorElement, href: string, event: EventName) {
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.addEventListener('click', () => track(event));
}
track('home_view');
trackArrival();

/* ---------- Cards ---------- */
function toolCard(t: Tool): HTMLElement {
  const live = t.status === 'live';
  const head = el(
    'div',
    { class: 'card__head' },
    icon(t.icon, 'card__icon'),
    el(
      'span',
      { class: 'card__badges' },
      isNew(t) ? el('span', { class: 'badge badge--new' }, 'New') : null,
      live ? el('span', { class: 'badge badge--live' }, 'Live') : el('span', { class: 'badge' }, 'Coming soon'),
    ),
  );
  const body = el(
    'div',
    { class: 'card__body' },
    el('span', { class: 'card__cat' }, t.category),
    el('h3', { class: 'card__name' }, t.name),
    el('p', { class: 'card__desc' }, t.description),
    el('p', { class: 'card__instead' }, el('b', {}, 'Instead of '), t.insteadOf),
  );
  if (live && t.href) {
    const cta = el('span', { class: 'card__cta' }, `Open ${t.name}`);
    cta.append(icon('arrow'));
    body.append(cta);
    const a = el('a', { class: 'card', href: t.href }, head, body);
    a.style.setProperty('--c', `var(--${t.colour})`);
    a.addEventListener('click', () => track(`tool_open:${t.id}` as EventName));
    return a;
  }
  // Coming soon: not a link. "I want this" tells us what to build first.
  const want = el('button', { type: 'button', class: 'want', 'aria-pressed': 'false' }, 'I want this');
  want.addEventListener('click', () => {
    if (want.getAttribute('aria-pressed') === 'true') return;
    track(`tool_want:${t.id}` as EventName);
    want.setAttribute('aria-pressed', 'true');
    want.textContent = 'Noted. Thanks!';
  });
  body.append(want);
  const div = el('article', { class: 'card card--soon', 'aria-label': `${t.name}, coming soon` }, head, body);
  div.style.setProperty('--c', `var(--${t.colour})`);
  return div;
}

function suggestCard(): HTMLElement {
  const a = el('a', { class: 'btn btn--primary', href: SUGGEST_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Suggest a tool');
  return el(
    'article',
    { class: 'card card--suggest' },
    el(
      'div',
      { class: 'card__body' },
      el('h3', {}, 'Know an app that asks too much?'),
      el('p', {}, "If it wants your email just to do one small job, tell us. We'll build a Keyring version."),
      a,
    ),
  );
}

/* ---------- New tools: a link at the top of the page ---------- */
const announce = document.getElementById('announce');
const fresh = TOOLS.filter((t) => isNew(t) && t.href);
if (announce && fresh.length) {
  const t = fresh[0]!;
  const a = el('a', { class: 'announce', href: t.href }, el('span', { class: 'announce__tag' }, 'Just launched'), `Try ${t.name}`);
  a.append(icon('arrow', 'announce__arrow'));
  a.addEventListener('click', () => track(`tool_open:${t.id}` as EventName));
  announce.replaceChildren(a);
  announce.hidden = false;
}

/* ---------- Library: search + category chips ---------- */
const grid = document.getElementById('tool-grid')!;
const chips = document.getElementById('chips')!;
const search = document.getElementById('tool-search') as HTMLInputElement;
const empty = document.getElementById('empty')!;
const note = document.getElementById('results-note')!;

let category: ToolCategory | 'All' = 'All';
const cards = new Map(TOOLS.map((t) => [t.id, toolCard(t)] as const));
const suggest = suggestCard();

for (const c of ['All', ...CATEGORIES] as const) {
  const b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(c === category) }, c);
  b.addEventListener('click', () => {
    if (c !== 'All' && c !== category) track(`filter:${c.toLowerCase()}` as EventName);
    category = c;
    chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  });
  chips.append(b);
}

function render() {
  const q = search.value.trim();
  const shown = sortTools(TOOLS).filter((t) => (category === 'All' || t.category === category) && matchesSearch(t, q));
  grid.replaceChildren(...shown.map((t) => cards.get(t.id)!), suggest);
  empty.hidden = shown.length > 0;
  // The suggest card repeats the empty state's message, so hide it then.
  suggest.hidden = shown.length === 0;
  const filtered = q || category !== 'All';
  note.textContent = !filtered
    ? ''
    : shown.length === 0
      ? 'No tools match.'
      : `${shown.length} ${shown.length === 1 ? 'tool' : 'tools'}${category !== 'All' ? ` in ${category}` : ''}${q ? ` matching "${q}"` : ''}.`;
}

let missTimer: number | undefined;
search.addEventListener('input', () => {
  render();
  // A search that finds nothing tells us what to build. Count it once typing settles.
  window.clearTimeout(missTimer);
  const q = search.value.trim();
  if (q.length >= 3 && !TOOLS.some((t) => matchesSearch(t, q))) missTimer = window.setTimeout(() => trackSearchMiss(), 1500);
});
render();
