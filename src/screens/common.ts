/** Bits shared by every screen: top bar, footer, message screens. */
import '../styles/shell.css';
import { FEEDBACK_URL, SOURCE_URL } from '../config';
import { savedGroups } from '../device';
import { h } from '../ui/dom';
import { mascot, type Pose } from '../ui/mascot';

/**
 * Skip control. A button, never a fragment link: on group pages everything after # in the
 * address is the group's key, so a fragment link would overwrite it (and the app's click
 * router would push that into history). It moves focus to the page's main heading instead.
 */
export function skipToContent() {
  const target = document.querySelector<HTMLElement>('main h1, h1');
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: false });
}

/** The quiet link inside a group: back to your groups when there are several, otherwise to Split. */
export function quietLinkLabel(savedCount: number): string {
  return savedCount > 1 ? 'Your groups' : 'Split';
}

/**
 * The site header, with the same geometry as the rest of the site (see styles/shell.css).
 * On the landing and privacy screens it carries the site navigation; inside a group and on
 * message screens it stays quiet (the wordmark and one text link), so the group is the focus.
 */
export function topbar(opts: { nav?: 'split' | 'privacy' } = {}) {
  const link = (href: string, label: string, key: string, colour?: string) =>
    h('a', { href, 'aria-current': opts.nav === key ? 'page' : undefined, '--c': colour ? `var(--${colour})` : undefined }, label);
  return h(
    'header',
    { class: 'topbar' },
    h('button', { class: 'skip', type: 'button', onclick: skipToContent }, 'Skip to content'),
    h('a', { class: 'wordmark', href: '/', 'aria-label': 'Keyring home' }, mascot('hello'), 'Keyring'),
    opts.nav
      ? h(
          'nav',
          { class: 'topnav', 'aria-label': 'Main' },
          link('/split', 'Split', 'split', 'sun'),
          link('/qr', 'QR codes', 'qr', 'bubblegum'),
          link('/guides', 'Guides', 'guides'),
          link('/privacy', 'Privacy', 'privacy'),
        )
      : h('a', { class: 'topbar__quiet', href: '/split' }, quietLinkLabel(savedGroups().length)),
  );
}

/** One footer for the whole site. Inside a group, "Start your own group" replaces "Split". */
export function footer(opts: { startLink?: boolean } = {}) {
  const ext = (href: string, label: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
  return h(
    'footer',
    { class: 'foot' },
    h('a', { class: 'foot__logo', href: '/' }, mascot('hello'), 'Keyring'),
    h(
      'div',
      { class: 'foot__links' },
      opts.startLink ? h('a', { href: '/split' }, 'Start your own group') : h('a', { href: '/split' }, 'Split'),
      h('a', { href: '/qr' }, 'QR codes'),
      h('a', { href: '/qr/wifi' }, 'Wi-Fi QR codes'),
      h('a', { href: '/guides' }, 'Guides'),
      h('a', { href: '/privacy' }, 'How privacy works'),
      FEEDBACK_URL ? ext(FEEDBACK_URL, 'Feedback') : null,
      SOURCE_URL ? ext(SOURCE_URL, 'Source code') : null,
    ),
    h('p', { class: 'foot__note' }, 'No accounts, no ads, no cookies. We count anonymous totals only.'),
    h('p', { class: 'foot__note' }, '© 2026 Keyring'),
  );
}

/**
 * A full-page message (missing key, group gone, offline…).
 * Callers pass only fixed strings: the title goes into document.title, so it must never
 * contain group data (names, amounts) or anything from the address.
 */
export function messageScreen(pose: Pose, title: string, text: string, ...actions: Node[]) {
  document.title = `${title} · Keyring Split`;
  return h(
    'main',
    { class: 'page' },
    topbar(),
    h('div', { class: 'message' }, mascot(pose), h('h1', null, title), h('p', { class: 'muted' }, text), ...actions),
    footer(),
  );
}
