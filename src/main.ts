/** Keyring Split: a tiny router over three screens. */
import './styles/fonts.css';
import './styles/keyring.css';
import './app.css';
import { renderCreate } from './screens/create';
import { renderGroup } from './screens/group';
import { renderPrivacy } from './screens/privacy';
import type { GroupSession } from './sync/session';
import { trackArrival } from './analytics/source';

const root = document.getElementById('app')!;
let current: GroupSession | undefined;
let navId = 0;

// Tagged links (?utm_source=…) to /split. Never on group links: those are only ever shared privately.
if (!location.pathname.startsWith('/g/')) trackArrival();

function route(state?: { justCreated?: boolean; session?: GroupSession }) {
  current?.stop();
  current = undefined;
  const id = ++navId;
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  const path = location.pathname;
  window.scrollTo(0, 0);
  if (path.startsWith('/g/')) {
    void renderGroup(root, go, state).then((s) => {
      if (id === navId) current = s;
      else s?.stop();
    });
  } else if (path === '/privacy') {
    renderPrivacy(root);
  } else if (path === '/') {
    // The Keyring homepage is its own page, not part of this app.
    location.replace('/');
  } else {
    document.title = 'Free Encrypted Bill Splitter for Groups, No Account · Keyring';
    renderCreate(root, go);
  }
}

export function isAppPath(path: string) {
  return path === '/split' || path === '/split/' || path === '/privacy' || path.startsWith('/g/');
}

function go(path: string, state?: unknown) {
  if (!isAppPath(path.split('#')[0]!)) {
    location.href = path;
    return;
  }
  history.pushState(null, '', path);
  route(state as Parameters<typeof route>[0]);
}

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
window.addEventListener('popstate', () => route());
route();
