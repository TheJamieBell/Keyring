/** Bits shared by every screen: top bar, footer, message screens. */
import { FEEDBACK_URL, SOURCE_URL } from '../config';
import { h } from '../ui/dom';
import { mascot, type Pose } from '../ui/mascot';

/**
 * The site header. On the landing and privacy screens it carries the same tool navigation as the
 * rest of the site; inside a group it stays quiet (just the wordmark), so the group is the focus.
 */
export function topbar(opts: { nav?: 'split' | 'privacy' } = {}) {
  const link = (href: string, label: string, key: string, colour?: string) =>
    h('a', { href, 'aria-current': opts.nav === key ? 'page' : undefined, '--c': colour ? `var(--${colour})` : undefined }, label);
  return h(
    'header',
    { class: 'topbar' },
    h('a', { class: 'wordmark', href: '/' }, mascot('hello'), 'Keyring'),
    opts.nav
      ? h('nav', { class: 'topnav', 'aria-label': 'Main' }, link('/split', 'Split', 'split', 'sun'), link('/qr', 'QR codes', 'qr', 'bubblegum'), link('/privacy', 'Privacy', 'privacy'))
      : null,
  );
}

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
      h('a', { href: '/guides/split-holiday-costs' }, 'Guides'),
      h('a', { href: '/privacy' }, 'How privacy works'),
      FEEDBACK_URL ? ext(FEEDBACK_URL, 'Feedback') : null,
      SOURCE_URL ? ext(SOURCE_URL, 'Source code') : null,
    ),
    h('p', { class: 'foot__note' }, 'No accounts, no ads, no cookies. We count anonymous totals only.'),
    h(
      'p',
      { class: 'foot__note' },
      '© 2026 the Keyring authors. Open source under the ',
      SOURCE_URL ? ext(`${SOURCE_URL}/blob/main/LICENSE`, 'AGPL-3.0 licence') : 'AGPL-3.0 licence',
      '.',
    ),
  );
}

export function messageScreen(pose: Pose, title: string, text: string, ...actions: Node[]) {
  return h(
    'main',
    { class: 'page' },
    topbar(),
    h('div', { class: 'message' }, mascot(pose), h('h1', null, title), h('p', { class: 'muted' }, text), ...actions),
    footer(),
  );
}
