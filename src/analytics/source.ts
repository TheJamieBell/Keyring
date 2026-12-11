/**
 * Where visits come from, counted once when someone arrives from outside the site.
 *
 * 1. A tagged link wins: keyring.site/qr?utm_source=email (or ?from=reddit).
 * 2. Otherwise, the kind of site they clicked through from (document.referrer):
 *    Google, Bing, ChatGPT, Reddit and so on. Search engines send only their
 *    address, never what was searched.
 * 3. No referrer at all counts as "direct" (typed, bookmarked, or an app that hides it).
 *
 * Only a name from the fixed list in events.ts is sent, never the referring address,
 * and never anything else in the link. Moving between Keyring pages counts nothing.
 * Never runs on group links. Tags are then removed from the address bar, so links
 * people copy and pass on don't carry them.
 */
import { CAMPAIGNS, PAGES, SOURCES, kindOf, type EventName } from './events';
import { track } from './track';

const TAG_ALIASES: Record<string, string> = {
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
  ig: 'instagram',
  chatgpt_com: 'chatgpt',
  'chatgpt.com': 'chatgpt',
  openai: 'chatgpt',
};

const TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'from', 'ref'];

/** A source from a tagged link, or null if the link isn't tagged. */
export function sourceOf(search: string): string | null {
  const p = new URLSearchParams(search);
  const raw = (p.get('utm_source') ?? p.get('from') ?? p.get('ref') ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (SOURCES.includes(raw) && raw !== 'direct' && raw !== 'referral') return raw;
  return TAG_ALIASES[raw] ?? 'other';
}

/**
 * A campaign label from utm_campaign, only if it's on the fixed list in events.ts.
 * Anything else becomes "other": the value people put in a link is never sent.
 */
export function campaignOf(search: string): string | null {
  const raw = (new URLSearchParams(search).get('utm_campaign') ?? '').trim().toLowerCase();
  if (!raw) return null;
  return (CAMPAIGNS as readonly string[]).includes(raw) ? raw : 'other';
}

/** Referring sites, matched on the end of the host name. Order matters: Gemini before Google. */
/** A country-style ending: .com, .co.uk, .com.au, .de … */
const TLD = String.raw`(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})`;
const host = (pattern: string) => new RegExp(String.raw`(^|\.)` + pattern + '$');

const HOSTS: [RegExp, string][] = [
  [/(^|\.)gemini\.google\.com$/, 'gemini'],
  [/(^|\.)bard\.google\.com$/, 'gemini'],
  [/(^|\.)mail\.google\.com$/, 'email'],
  [host(String.raw`google\.` + TLD), 'google'],
  [/^com\.google\.android\.googlequicksearchbox$/, 'google'],
  [/^com\.google\.android\.gm$/, 'email'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)ecosia\.org$/, 'ecosia'],
  [host(String.raw`yahoo\.` + TLD), 'yahoo'],
  [/(^|\.)search\.brave\.com$/, 'brave'],
  [host(String.raw`yandex\.` + TLD), 'search-other'],
  [/(^|\.)(startpage\.com|qwant\.com|kagi\.com|baidu\.com|naver\.com|search\.aol\.com)$/, 'search-other'],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$/, 'chatgpt'],
  [/(^|\.)perplexity\.ai$/, 'perplexity'],
  [/(^|\.)claude\.ai$/, 'claude'],
  [/(^|\.)copilot\.microsoft\.com$/, 'copilot'],
  [/(^|\.)(reddit\.com|redd\.it)$/, 'reddit'],
  [/(^|\.)news\.ycombinator\.com$/, 'hn'],
  [/(^|\.)producthunt\.com$/, 'producthunt'],
  [/(^|\.)indiehackers\.com$/, 'indiehackers'],
  [/(^|\.)dev\.to$/, 'devto'],
  [/(^|\.)github\.com$/, 'github'],
  [/(^|\.)alternativeto\.net$/, 'alternativeto'],
  [/(^|\.)saashub\.com$/, 'saashub'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)whatsapp\.com$/, 'whatsapp'],
  [/(^|\.)(outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.proton\.me)$/, 'email'],
];

/**
 * The source for a referrer. null = came from another Keyring page (not an arrival).
 * Note mail.yahoo.com is listed after yahoo search, so it's matched by the yahoo rule first:
 * that's acceptable (rare), and keeps the list simple.
 */
export function referrerSource(referrer: string, ownHost: string): string | null {
  if (!referrer) return 'direct';
  let host: string;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return 'referral';
  }
  if (!host) return 'direct';
  if (host === ownHost || host === 'keyring.site' || host.endsWith('.keyring.site')) return null;
  for (const [re, src] of HOSTS) if (re.test(host)) return src;
  return 'referral';
}

/** The page id for a path (see PAGES in events.ts), or null for pages we don't track landings on. */
export function pageOf(path: string): string | null {
  const p = path.replace(/\/+$/, '') || '/';
  for (const [id, href] of Object.entries(PAGES)) if (href === p) return id;
  return null;
}

/** Everything to count for one page load. Pure, so it can be tested. */
export function arrivalEvents(search: string, referrer: string, path: string, ownHost: string): string[] {
  const src = sourceOf(search) ?? referrerSource(referrer, ownHost);
  if (!src) return [];
  const out = [`arrived:${src}`];
  const page = pageOf(path);
  const kind = kindOf(src);
  if (page) {
    out.push(`landed:${page}`, `arrived_to:${kind}.${page}`);
    if (kind === 'search' || kind === 'ai') out.push(`search_landing:${page}`);
  }
  const campaign = campaignOf(search);
  if (campaign) out.push(`campaign:${campaign}`);
  return out;
}

/** Call once when a page loads. */
export function trackArrival() {
  if (location.pathname.startsWith('/g/')) return;
  // A reload or back/forward isn't a new arrival.
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  const repeat = nav?.type === 'reload' || nav?.type === 'back_forward';
  if (!repeat) track(...(arrivalEvents(location.search, document.referrer, location.pathname, location.hostname) as EventName[]));
  const url = new URL(location.href);
  if (!TAGS.some((t) => url.searchParams.has(t))) return;
  try {
    for (const t of TAGS) url.searchParams.delete(t);
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch {
    /* leave the address alone */
  }
}

/* ---------- Links to tools, by where they were clicked ---------- */

const TOOL_PATHS: Record<string, string> = { '/split': 'split', '/qr': 'qr', '/qr/wifi': 'qr' };

/** Which tool a link goes to, and where on the page it sat. Pure, for tests. */
export function toolLinkEvent(linkPath: string, currentPath: string, where: { header: boolean; footer: boolean; homeTag: boolean }, pageKind: 'home' | 'guide' | 'page'): string | null {
  const norm = (p: string) => p.replace(/\/+$/, '') || '/';
  const tool = TOOL_PATHS[norm(linkPath)];
  if (!tool) return null;
  // A link to the tool you're already in isn't discovery.
  if (TOOL_PATHS[norm(currentPath)] === tool) return null;
  const place = where.header ? 'header' : where.footer ? 'footer' : where.homeTag ? 'home-tag' : pageKind === 'guide' ? 'guide' : 'page';
  return `tool_from:${tool}.${place}`;
}

/**
 * Count clicks on links to a live tool, by placement, and on the feedback link.
 * Only the tool and a fixed placement name are sent.
 */
export function trackToolLinks(pageKind: 'home' | 'guide' | 'page') {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    // The feedback form. "Suggest a tool" uses the same form and is counted on its own (suggest_click).
    if (a.hostname === 'tally.so' && !a.hasAttribute('data-suggest')) return track('feedback_click');
    if (a.origin !== location.origin) return;
    const name = toolLinkEvent(a.pathname, location.pathname, { header: !!a.closest('header'), footer: !!a.closest('footer'), homeTag: a.hasAttribute('data-open') }, pageKind);
    if (name) track(name as EventName);
  }, { capture: true });
}
