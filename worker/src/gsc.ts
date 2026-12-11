/**
 * Google Search Console, read-only, for the private stats page.
 *
 * Uses a Google Cloud service account that the owner added to the Search Console
 * property as a (restricted) user. Its JSON key is the Worker secret
 * GSC_SERVICE_ACCOUNT. Without it, the stats page shows how to connect.
 *
 * What comes back is Google's own aggregate data: searches that showed keyring.site,
 * clicks, positions. Google already hides rare searches. Nothing here is about a person.
 * We don't store it: it's fetched when the stats page asks, and cached for a few hours.
 */

import { PAGES } from '../../src/analytics/events';

/** The public, indexable pages (the same list the stats page counts landings on). */
export const PUBLIC_PATHS = Object.values(PAGES);

export interface GscEnv {
  /** The service account's JSON key (a Worker secret). */
  GSC_SERVICE_ACCOUNT?: string;
  /** Optional: the property, e.g. "sc-domain:keyring.site". Found automatically if not set. */
  GSC_SITE?: string;
}

type Fetch = typeof fetch;

export interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface Totals {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface Window {
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  totals: Totals;
  prevTotals: Totals;
}

export interface SearchReport {
  connected: true;
  site: string;
  /** Main window: 28 days ending yesterday (Pacific time, Google's days), and the 28 before. */
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  totals: Totals;
  prevTotals: Totals;
  /** The same totals for 7 and 90 days, each with the window before. */
  week: Window;
  quarter: Window;
  /** Every day of the last 180, where Google has a row. */
  daily: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
  /** Google's first day still being collected ("provisional"), if it said. */
  firstIncompleteDate: string | null;
  /** Search phrase + the page Google showed for it (28 days). */
  queries: { query: string; page: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null; prevImpressions: number; prevClicks: number }[];
  /** Search phrase alone, all pages together (28 days). Totals differ from the rows above: see the notes. */
  queryTotals: { query: string; clicks: number; impressions: number; ctr: number; position: number; prevImpressions: number; prevClicks: number; prevPosition: number | null }[];
  /** Phrases that had impressions in the previous 28 days but none now. */
  lostQueries: { query: string; prevImpressions: number; prevClicks: number }[];
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number; prevImpressions: number; prevClicks: number; prevPosition: number | null }[];
  countries: { country: string; clicks: number; impressions: number; ctr: number; position: number }[];
  devices: { device: string; clicks: number; impressions: number; ctr: number; position: number }[];
  fetchedAt: string;
}

export interface SearchUnavailable {
  connected: false;
  /** not_set: no key yet; bad_key: the secret isn't a valid key; auth: Google refused it; no_site: it can't see keyring.site; error: anything else. */
  reason: 'not_set' | 'bad_key' | 'auth' | 'no_site' | 'error';
  /** The service account's email, so the page can say exactly who to add in Search Console. */
  account?: string;
  detail?: string;
}

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://searchconsole.googleapis.com/webmasters/v3';

const b64url = (bytes: Uint8Array | string) => {
  const s = typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** A signed JWT asking Google for a read-only Search Console token. Exported for tests. */
export async function signedAssertion(email: string, privateKeyPem: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(privateKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const enc = new TextEncoder();
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${head}.${claims}`)));
  return `${head}.${claims}.${b64url(sig)}`;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => day(new Date(Date.parse(s + 'T00:00:00Z') + n * 86_400_000));

function totalsOf(rows: GscRow[]): Totals {
  const r = rows[0];
  return r ? { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position } : { clicks: 0, impressions: 0, ctr: 0, position: 0 };
}

type Connected = { ok: true; token: string; account: string; site: string };
type Failed = { ok: false; result: SearchUnavailable };

/** Get a read-only token and find the property. Shared by the search report and the index check. */
async function connect(env: GscEnv, f: Fetch): Promise<Connected | Failed> {
  const fail = (result: SearchUnavailable): Failed => ({ ok: false, result });
  if (!env.GSC_SERVICE_ACCOUNT) return fail({ connected: false, reason: 'not_set' });
  let sa: { client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(env.GSC_SERVICE_ACCOUNT);
  } catch {
    return fail({ connected: false, reason: 'bad_key', detail: 'The secret is not valid JSON. Paste the whole key file.' });
  }
  if (!sa.client_email || !sa.private_key) return fail({ connected: false, reason: 'bad_key', detail: 'The key file has no client_email or private_key.' });
  const account = sa.client_email;

  let token: string;
  try {
    const assertion = await signedAssertion(account, sa.private_key);
    const res = await f(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    if (!res.ok) return fail({ connected: false, reason: 'auth', account, detail: `Google said ${res.status}.` });
    token = ((await res.json()) as { access_token: string }).access_token;
  } catch {
    return fail({ connected: false, reason: 'bad_key', account, detail: "The private key couldn't be read." });
  }

  // Which property? Prefer the setting, then a domain property, then the https one.
  let site = env.GSC_SITE;
  if (!site) {
    const res = await f(`${API}/sites`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return fail({ connected: false, reason: 'error', account, detail: `Listing properties: ${res.status}.` });
    const list = (((await res.json()) as { siteEntry?: { siteUrl: string }[] }).siteEntry ?? []).map((x) => x.siteUrl);
    site = list.find((x) => x === 'sc-domain:keyring.site') ?? list.find((x) => x.includes('keyring.site'));
    if (!site) return fail({ connected: false, reason: 'no_site', account });
  }
  return { ok: true, token, account, site };
}

/** A window of n days ending on `to`, and the n days before it. */
function windowOf(to: string, n: number) {
  const from = addDays(to, -(n - 1));
  const prevTo = addDays(from, -1);
  return { from, to, prevFrom: addDays(prevTo, -(n - 1)), prevTo };
}

export async function searchReport(env: GscEnv, f: Fetch = fetch, today = new Date()): Promise<SearchReport | SearchUnavailable> {
  const c = await connect(env, f);
  if (!c.ok) return c.result;
  const { token, account, site } = c;
  const auth = { Authorization: `Bearer ${token}` };

  // Search Console data runs about two days behind; "all" includes the freshest (provisional) numbers.
  const to = addDays(day(today), -1);
  const m = windowOf(to, 28), w = windowOf(to, 7), qt = windowOf(to, 90);

  const q = async (startDate: string, endDate: string, dimensions: string[], rowLimit = 250): Promise<{ rows: GscRow[]; firstIncomplete: string | null }> => {
    const res = await f(`${API}/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate, endDate, dimensions, rowLimit, dataState: 'all' }),
    });
    if (res.status === 403) throw Object.assign(new Error('no_site'), { code: 'no_site' });
    if (!res.ok) throw Object.assign(new Error(`query ${res.status}`), { code: 'error' });
    const j = (await res.json()) as { rows?: GscRow[]; metadata?: { first_incomplete_date?: string; firstIncompleteDate?: string } };
    return { rows: j.rows ?? [], firstIncomplete: j.metadata?.first_incomplete_date ?? j.metadata?.firstIncompleteDate ?? null };
  };
  const rows = async (...a: Parameters<typeof q>) => (await q(...a)).rows;

  try {
    const [tot, prevTot, wTot, wPrev, qTot, qPrev, daily, qp, prevQp, qOnly, prevQOnly, pages, prevPages, countries, devices] = await Promise.all([
      rows(m.from, m.to, []),
      rows(m.prevFrom, m.prevTo, []),
      rows(w.from, w.to, []),
      rows(w.prevFrom, w.prevTo, []),
      rows(qt.from, qt.to, []),
      rows(qt.prevFrom, qt.prevTo, []),
      q(addDays(to, -179), to, ['date'], 200),
      rows(m.from, m.to, ['query', 'page'], 1000),
      rows(m.prevFrom, m.prevTo, ['query', 'page'], 1000),
      rows(m.from, m.to, ['query'], 1000),
      rows(m.prevFrom, m.prevTo, ['query'], 1000),
      rows(m.from, m.to, ['page'], 200),
      rows(m.prevFrom, m.prevTo, ['page'], 200),
      rows(m.from, m.to, ['country'], 15),
      rows(m.from, m.to, ['device'], 5),
    ]);
    const prevQ = new Map(prevQp.map((r) => [r.keys.join('\u0000'), r]));
    const prevQO = new Map(prevQOnly.map((r) => [r.keys[0]!, r]));
    const nowQO = new Set(qOnly.map((r) => r.keys[0]!));
    const prevP = new Map(prevPages.map((r) => [r.keys[0]!, r]));
    const four = (r: GscRow) => ({ clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position });
    return {
      connected: true,
      site,
      ...m,
      totals: totalsOf(tot),
      prevTotals: totalsOf(prevTot),
      week: { ...w, totals: totalsOf(wTot), prevTotals: totalsOf(wPrev) },
      quarter: { ...qt, totals: totalsOf(qTot), prevTotals: totalsOf(qPrev) },
      daily: daily.rows.map((r) => ({ date: r.keys[0]!, ...four(r) })),
      firstIncompleteDate: daily.firstIncomplete,
      queries: qp.map((r) => {
        const p = prevQ.get(r.keys.join('\u0000'));
        return { query: r.keys[0]!, page: r.keys[1]!, ...four(r), prevPosition: p?.position ?? null, prevImpressions: p?.impressions ?? 0, prevClicks: p?.clicks ?? 0 };
      }),
      queryTotals: qOnly.map((r) => {
        const p = prevQO.get(r.keys[0]!);
        return { query: r.keys[0]!, ...four(r), prevImpressions: p?.impressions ?? 0, prevClicks: p?.clicks ?? 0, prevPosition: p?.position ?? null };
      }),
      lostQueries: prevQOnly.filter((r) => !nowQO.has(r.keys[0]!)).map((r) => ({ query: r.keys[0]!, prevImpressions: r.impressions, prevClicks: r.clicks })),
      pages: pages.map((r) => {
        const p = prevP.get(r.keys[0]!);
        return { page: r.keys[0]!, ...four(r), prevImpressions: p?.impressions ?? 0, prevClicks: p?.clicks ?? 0, prevPosition: p?.position ?? null };
      }),
      countries: countries.map((r) => ({ country: r.keys[0]!, ...four(r) })),
      devices: devices.map((r) => ({ device: r.keys[0]!, ...four(r) })),
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'no_site') return { connected: false, reason: 'no_site', account };
    return { connected: false, reason: 'error', account, detail: (e as Error).message };
  }
}

/* ---------- Index status (URL Inspection API), public pages only ---------- */

export interface IndexRow {
  path: string;
  /** PASS / NEUTRAL / FAIL / VERDICT_UNSPECIFIED, or "unavailable" if Google wouldn't say. */
  verdict: string;
  coverage: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  lastCrawl: string | null;
}
export interface IndexReport {
  connected: true;
  checkedAt: string;
  rows: IndexRow[];
}

const INSPECT = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
export const SITE_ORIGIN = 'https://keyring.site';

/**
 * Asks Google how it sees each public page. Read-only: it never submits URLs or requests indexing.
 * Only the fixed list of public pages is inspected, never a group link.
 */
export async function indexReport(env: GscEnv, f: Fetch = fetch, paths: string[] = PUBLIC_PATHS): Promise<IndexReport | SearchUnavailable> {
  const c = await connect(env, f);
  if (!c.ok) return c.result;
  const rows = await Promise.all(
    paths.filter((p) => !p.startsWith('/g/')).map(async (path): Promise<IndexRow> => {
      try {
        const res = await f(INSPECT, {
          method: 'POST',
          headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ inspectionUrl: SITE_ORIGIN + path, siteUrl: c.site, languageCode: 'en-GB' }),
        });
        if (!res.ok) return { path, verdict: 'unavailable', coverage: `Google said ${res.status}`, googleCanonical: null, userCanonical: null, lastCrawl: null };
        const r = ((await res.json()) as { inspectionResult?: { indexStatusResult?: Record<string, string> } }).inspectionResult?.indexStatusResult ?? {};
        return { path, verdict: r.verdict ?? 'VERDICT_UNSPECIFIED', coverage: r.coverageState ?? null, googleCanonical: r.googleCanonical ?? null, userCanonical: r.userCanonical ?? null, lastCrawl: r.lastCrawlTime ?? null };
      } catch {
        return { path, verdict: 'unavailable', coverage: null, googleCanonical: null, userCanonical: null, lastCrawl: null };
      }
    }),
  );
  return { connected: true, checkedAt: new Date().toISOString(), rows };
}
