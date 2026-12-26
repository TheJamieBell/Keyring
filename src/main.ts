/** Keyring Split: a tiny router over three screens. */
import './styles/fonts.css';
import './styles/keyring.css';
import './app.css';
import { renderCreate } from './screens/create';
import { renderGroup } from './screens/group';
import { renderPrivacy } from './screens/privacy';
import type { GroupSession } from './sync/session';
import { trackArrival, trackToolLinks } from './analytics/source';
import { clearToasts } from './ui/dom';
import { handlePopstate, leavingSheetEntry, resetSheets } from './ui/sheet';

const root = document.getElementById('app')!;
let current: GroupSession | undefined;
let navId = 0;

// Tagged links (?utm_source=…) to /split. Never on group links: those are only ever shared privately.
trackArrival();
trackToolLinks('page');

/** The href the page last rendered, so a popstate that changes only sheets never re-renders. */
let routedHref = '';

type RouteState = { justCreated?: boolean; session?: GroupSession };
/** first: the initial load. go: an in-app link or button. pop: Back or Forward. */
type Nav = { kind: 'first' } | { kind: 'go' } | { kind: 'pop'; y: number };

/** In-app navigations hand focus to the new page's heading, like a page load would for a screen reader. */
function focusHeading() {
  // A sheet that opened with the page (the sealed moment) keeps focus.
  if (document.querySelector('dialog[open]')) return;
  const heading = document.querySelector<HTMLElement>('main h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function settle(nav: Nav, path: string) {
  if (nav.kind === 'first') return;
  if (nav.kind === 'pop') {
    // Your groups is the first block on /split, so it always starts at the top.
    const top = path.startsWith('/g/') || path === '/privacy' ? nav.y : 0;
    window.scrollTo({ top, behavior: 'instant' });
  }
  focusHeading();
}

function route(state?: RouteState, nav: Nav = { kind: 'first' }) {
  current?.stop();
  current = undefined;
  const id = ++navId;
  resetSheets();
  clearToasts();
  routedHref = location.href;
  const path = location.pathname;
  if (nav.kind !== 'pop') window.scrollTo({ top: 0, behavior: 'instant' });
  if (path.startsWith('/g/')) {
    void renderGroup(root, go, state).then((s) => {
      if (id === navId) {
        current = s;
        settle(nav, path);
      } else s?.stop();
    });
  } else if (path === '/privacy') {
    renderPrivacy(root);
    settle(nav, path);
  } else if (path === '/') {
    // The Keyring homepage is its own page, not part of this app.
    location.replace('/');
  } else {
    document.title = 'Free Bill & Expense Splitter for Groups, No Sign-Up · Keyring';
    renderCreate(root, go);
    settle(nav, path);
  }
}

export function isAppPath(path: string) {
  return path === '/split' || path === '/split/' || path === '/privacy' || path.startsWith('/g/');
}

/**
 * Navigate inside the app. opts.replace swaps the current entry instead of adding one
 * (after sealing a group, so Back skips the spent form).
 */
export function go(path: string, state?: unknown, opts?: { replace?: boolean }) {
  if (!isAppPath(path.split('#')[0]!)) {
    location.href = path;
    return;
  }
  // Leaving from an open sheet's entry: replace it, so Back lands on the page under the sheet.
  const fromSheet = leavingSheetEntry();
  // Keep this page's scroll position for when Back returns to it.
  history.replaceState({ ...((history.state as object | null) ?? {}), y: Math.round(window.scrollY) }, '', location.href);
  if (opts?.replace || fromSheet) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  route(state as RouteState | undefined, { kind: 'go' });
}

// Scroll is restored by route() once the page underneath has rendered, not by the browser.
history.scrollRestoration = 'manual';

// Internal links navigate without a reload.
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.('a');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  // Only the app's own pages are handled here; anything else (the homepage) is a normal page load.
  if (!isAppPath(url.pathname)) return;
  e.preventDefault();
  go(url.pathname + url.hash);
});
window.addEventListener('popstate', (e) => {
  // Back with a sheet open closes the sheet and stays on the page.
  if (handlePopstate(e.state)) return;
  // Same page, only a spent sheet entry: nothing to redraw.
  if (location.href === routedHref) return;
  const y = (e.state as { y?: unknown } | null)?.y;
  route(undefined, { kind: 'pop', y: typeof y === 'number' ? y : 0 });
});
route();
