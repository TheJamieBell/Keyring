/** Bits shared by every screen: top bar, footer, message screens. */
import { FEEDBACK_URL, SOURCE_URL } from '../config';
import { h } from '../ui/dom';
import { mascot, type Pose } from '../ui/mascot';

export function topbar(...right: (Node | null)[]) {
  return h('header', { class: 'topbar' }, h('a', { class: 'wordmark', href: '/' }, mascot('hello'), 'Keyring'), ...right);
}

export function footer(opts: { startLink?: boolean } = {}) {
  return h(
    'footer',
    { class: 'foot' },
    opts.startLink ? h('a', { href: '/split' }, 'Start your own group') : null,
    h('a', { href: '/privacy' }, 'How privacy works'),
    FEEDBACK_URL ? h('a', { href: FEEDBACK_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Feedback?') : null,
    SOURCE_URL ? h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Source code') : null,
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
