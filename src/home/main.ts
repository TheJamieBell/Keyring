/**
 * Keyring homepage. The live tools are static HTML (so they show before JavaScript and to crawlers);
 * this script adds the "Coming next" votes from the registry, a link back to this device's saved
 * Split groups (a count only, read from this browser), and the anonymous counts.
 * Writes no storage; no network requests except the allowlisted counts.
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './home.css';
import { SUGGEST_URL, TOOLS } from '../tools';
import { ICONS } from './icons';
import { track } from '../analytics/track';
import { trackArrival, trackToolLinks } from '../analytics/source';
import type { EventName } from '../analytics/events';
import { savedGroups } from '../device';
import { deviceGroupsLabel } from './device-groups';
import { smoothScrollAfterLoad } from './ready';

/* ---------- Links ---------- */
document.querySelectorAll<HTMLAnchorElement>('[data-suggest]').forEach((a) => {
  a.href = SUGGEST_URL;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.addEventListener('click', () => track('suggest_click'));
});
document.querySelectorAll<HTMLAnchorElement>('[data-open]').forEach((a) =>
  a.addEventListener('click', () => track(`tool_open:${a.dataset.open}` as EventName)),
);
track('home_view');
trackArrival();
trackToolLinks('home');

// In-page links glide only after load and the first tap or key press, so the first jump to a #fragment is instant.
smoothScrollAfterLoad();

/* ---------- Your groups on this device ----------
   A way back for returning people. Only a count goes on the page: no names, balances or keys, and
   nothing is counted. Read-only; any storage error simply means no link. */
try {
  const label = deviceGroupsLabel(savedGroups().length);
  const tag = document.querySelector<HTMLAnchorElement>('#split-slot > a.tag');
  if (label && tag) {
    const a = document.createElement('a');
    a.className = 'device-groups';
    a.href = '/split';
    a.textContent = label;
    a.insertAdjacentHTML('beforeend', ICONS.arrow ?? '');
    tag.after(a);
  }
} catch {
  /* Storage blocked or unreadable: show nothing. */
}

/* ---------- Coming next: an uncut tag, the name, what it replaces, and a vote ---------- */
// Icons come only from the static ICONS map (fixed markup, never data); all text goes in with textContent.
const iconEl = (name: string, className: string): HTMLSpanElement => {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = ICONS[name] ?? '';
  return el;
};
const list = document.getElementById('next-list');
if (list) {
  const items = TOOLS.filter((t) => t.status !== 'live').map((t) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.className = 'next__text';
    const name = document.createElement('span');
    name.className = 'next__name';
    name.textContent = t.name;
    const instead = document.createElement('span');
    instead.className = 'next__instead';
    instead.textContent = `Instead of ${t.insteadOf}`;
    text.append(name, instead);
    const want = document.createElement('button');
    want.type = 'button';
    want.className = 'want';
    want.setAttribute('aria-pressed', 'false');
    want.setAttribute('aria-label', `I want this: ${t.name}`);
    want.textContent = 'I want this';
    want.addEventListener('click', () => {
      if (want.getAttribute('aria-pressed') === 'true') return;
      track(`tool_want:${t.id}` as EventName);
      want.setAttribute('aria-pressed', 'true');
      want.replaceChildren(iconEl('check', 'want__check'), document.createTextNode('Noted, thanks'));
      li.classList.add('is-wanted');
    });
    li.append(iconEl(t.icon, 'next__icon'), text, want);
    return li;
  });
  list.replaceChildren(...items);
  // Count once when the list is actually on screen, so "I want this" can be read against how often it was seen.
  if ('IntersectionObserver' in window) {
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        track('next_seen');
        seen.disconnect();
      }
    }, { threshold: 0.5 });
    seen.observe(list);
  }
}
