/**
 * Tagged links: count where a visit came from when the link says so,
 * e.g. keyring.site/qr?utm_source=email or ?from=reddit.
 *
 * Only a source from the fixed list in events.ts is counted (anything else
 * counts as "other"). Campaign names and any other text in the link are never
 * sent. The tag is then removed from the address bar, so a link someone copies
 * and shares onwards doesn't carry it.
 */
import { SOURCES, type EventName } from './events';
import { track } from './track';

const ALIASES: Record<string, (typeof SOURCES)[number]> = {
  hackernews: 'hn',
  'news.ycombinator.com': 'hn',
  ycombinator: 'hn',
  twitter: 'x',
  ph: 'producthunt',
  'dev.to': 'devto',
  ih: 'indiehackers',
  mail: 'email',
  newsletter: 'email',
  fb: 'facebook',
  li: 'linkedin',
};

const TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'from', 'ref'];

export function sourceOf(search: string): (typeof SOURCES)[number] | null {
  const p = new URLSearchParams(search);
  const raw = (p.get('utm_source') ?? p.get('from') ?? p.get('ref') ?? '').trim().toLowerCase();
  if (!raw) return null;
  if ((SOURCES as readonly string[]).includes(raw)) return raw as (typeof SOURCES)[number];
  return ALIASES[raw] ?? 'other';
}

/** Call once when a page loads. */
export function trackArrival() {
  const src = sourceOf(location.search);
  if (!src) return;
  track(`arrived:${src}` as EventName);
  try {
    const url = new URL(location.href);
    for (const t of TAGS) url.searchParams.delete(t);
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch {
    /* leave the address alone */
  }
}
