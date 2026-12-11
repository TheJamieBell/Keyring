/**
 * Count an action. Sends only event names (from the allowlist in events.ts),
 * batched every few seconds to our own server. No cookies, no IDs, no page
 * address, no referrer (source.ts sends only a fixed name for the kind of site, like "google"). Browsers with Do Not Track or Global Privacy Control
 * switched on send nothing at all.
 */
import { DEFS_VERSION, MAX_BATCH, type EventName } from './events';

const queue: EventName[] = [];
let timer: number | undefined;

const NO_COUNT = 'keyring.nocount';

/** "Don't count this device": set from the stats page, e.g. on the owner's own phone and laptop. */
export function isNoCount(): boolean {
  try {
    return localStorage.getItem(NO_COUNT) === '1';
  } catch {
    return false;
  }
}

export function setNoCount(on: boolean) {
  try {
    if (on) localStorage.setItem(NO_COUNT, '1');
    else localStorage.removeItem(NO_COUNT);
  } catch {
    /* storage blocked: nothing to remember */
  }
}

/** Search engine crawlers and automated browsers render pages too. Don't count them. */
export const BOT_UA = /bot|crawl|spider|slurp|googlebot|bingbot|google-inspectiontool|mediapartners|adsbot|facebookexternalhit|embedly|preview|headlesschrome|lighthouse|pagespeed|chrome-lighthouse|phantomjs|puppeteer|playwright/i;
export function isBot(ua: string, webdriver = false): boolean {
  return webdriver || BOT_UA.test(ua);
}

function optedOut(): boolean {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.globalPrivacyControl === true || n.doNotTrack === '1' || isNoCount() || isBot(n.userAgent, n.webdriver === true);
}

function flush() {
  window.clearTimeout(timer);
  timer = undefined;
  while (queue.length) {
    // v is the version of the event list (the same number for everyone), so the stats page knows when newer events began.
    const body = JSON.stringify({ e: queue.splice(0, MAX_BATCH), v: DEFS_VERSION });
    try {
      if (!navigator.sendBeacon?.('/api/e', body)) {
        void fetch('/api/e', { method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => {});
      }
    } catch {
      /* counting must never break the page */
    }
  }
}

function schedule() {
  if (timer === undefined) timer = window.setTimeout(flush, 4000);
}

export function track(...names: EventName[]) {
  if (optedOut()) return;
  queue.push(...names);
  schedule();
}

/** A homepage search that found nothing. Only the fact is counted, never the words. */
export function trackSearchMiss() {
  track('home_search_miss');
}

/** Track something only once per page load (e.g. a screen view). */
const once = new Set<string>();
export function trackOnce(name: EventName, key: string = name) {
  if (once.has(key)) return;
  once.add(key);
  track(name);
}

// Send whatever's queued when the page is hidden or closed.
addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
addEventListener('pagehide', flush);
