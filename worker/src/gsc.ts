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

export interface SearchReport {
  connected: true;
  site: string;
  /** Current period (28 days, ending yesterday) and the 28 days before it. */
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  totals: Totals;
  prevTotals: Totals;
  daily: { date: string; clicks: number; impressions: number }[];
  /** Search phrase + the page Google showed for it. */
  queries: { query: string; page: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null; prevImpressions: number }[];
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number; prevImpressions: number }[];
  countries: { country: string; clicks: number; impressions: number }[];
  devices: { device: string; clicks: number; impressions: number }[];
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

export async function searchReport(env: GscEnv, f: Fetch = fetch, today = new Date()): Promise<SearchReport | SearchUnavailable> {
  if (!env.GSC_SERVICE_ACCOUNT) return { connected: false, reason: 'not_set' };
  let sa: { client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(env.GSC_SERVICE_ACCOUNT);
  } catch {
    return { connected: false, reason: 'bad_key', detail: 'The secret is not valid JSON. Paste the whole key file.' };
  }
  if (!sa.client_email || !sa.private_key) return { connected: false, reason: 'bad_key', detail: 'The key file has no client_email or private_key.' };
  const account = sa.client_email;

  let token: string;
  try {
    const assertion = await signedAssertion(account, sa.private_key);
    const res = await f(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    if (!res.ok) return { connected: false, reason: 'auth', account, detail: `Google said ${res.status}.` };
    token = ((await res.json()) as { access_token: string }).access_token;
  } catch {
    return { connected: false, reason: 'bad_key', account, detail: "The private key couldn't be read." };
  }
  const auth = { Authorization: `Bearer ${token}` };

  // Which property? Prefer the setting, then a domain property, then the https one.
  let site = env.GSC_SITE;
  if (!site) {
    const res = await f(`${API}/sites`, { headers: auth });
    if (!res.ok) return { connected: false, reason: 'error', account, detail: `Listing properties: ${res.status}.` };
    const list = (((await res.json()) as { siteEntry?: { siteUrl: string }[] }).siteEntry ?? []).map((s) => s.siteUrl);
    site = list.find((s) => s === 'sc-domain:keyring.site') ?? list.find((s) => s.includes('keyring.site'));
    if (!site) return { connected: false, reason: 'no_site', account };
  }

  // Search Console data runs about two days behind; "all" includes the freshest numbers.
  const to = addDays(day(today), -1);
  const from = addDays(to, -27);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -27);

  const q = async (startDate: string, endDate: string, dimensions: string[], rowLimit = 250): Promise<GscRow[]> => {
    const res = await f(`${API}/sites/${encodeURIComponent(site!)}/searchAnalytics/query`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate, endDate, dimensions, rowLimit, dataState: 'all' }),
    });
    if (res.status === 403) throw Object.assign(new Error('no_site'), { code: 'no_site' });
    if (!res.ok) throw Object.assign(new Error(`query ${res.status}`), { code: 'error' });
    return ((await res.json()) as { rows?: GscRow[] }).rows ?? [];
  };

  try {
    const [tot, prevTot, daily, qp, prevQp, pages, prevPages, countries, devices] = await Promise.all([
      q(from, to, []),
      q(prevFrom, prevTo, []),
      q(prevFrom, to, ['date'], 100),
      q(from, to, ['query', 'page'], 200),
      q(prevFrom, prevTo, ['query', 'page'], 500),
      q(from, to, ['page'], 100),
      q(prevFrom, prevTo, ['page'], 100),
      q(from, to, ['country'], 10),
      q(from, to, ['device'], 5),
    ]);
    const prevQ = new Map(prevQp.map((r) => [r.keys.join('\u0000'), r]));
    const prevP = new Map(prevPages.map((r) => [r.keys[0]!, r]));
    return {
      connected: true,
      site,
      from,
      to,
      prevFrom,
      prevTo,
      totals: totalsOf(tot),
      prevTotals: totalsOf(prevTot),
      daily: daily.map((r) => ({ date: r.keys[0]!, clicks: r.clicks, impressions: r.impressions })),
      queries: qp.map((r) => {
        const p = prevQ.get(r.keys.join('\u0000'));
        return { query: r.keys[0]!, page: r.keys[1]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, prevPosition: p?.position ?? null, prevImpressions: p?.impressions ?? 0 };
      }),
      pages: pages.map((r) => ({ page: r.keys[0]!, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, prevImpressions: prevP.get(r.keys[0]!)?.impressions ?? 0 })),
      countries: countries.map((r) => ({ country: r.keys[0]!, clicks: r.clicks, impressions: r.impressions })),
      devices: devices.map((r) => ({ device: r.keys[0]!, clicks: r.clicks, impressions: r.impressions })),
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'no_site') return { connected: false, reason: 'no_site', account };
    return { connected: false, reason: 'error', account, detail: (e as Error).message };
  }
}
