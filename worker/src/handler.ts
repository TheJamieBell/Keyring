/**
 * Keyring sync Worker. Stores opaque ciphertext in KV and nothing else.
 *
 *   GET    /api/blob/:id   → { rev, ciphertext }   (ETag = rev; If-None-Match → 304 for cheap polling)
 *   PUT    /api/blob/:id   { baseRev, ciphertext, writeHash?, ownerHash? }
 *                          Authorization: Bearer <writeToken>   (not needed on first create)
 *                          → { rev } or 409 { rev } if baseRev is stale
 *   DELETE /api/blob/:id   X-Owner-Token: <ownerToken>  → 204
 *   GET    /api/rates      → the ECB daily exchange rates (same for everyone)
 *
 * No logging of requests or content. The only things kept per group are the
 * ciphertext, a revision number and two SHA-256 hashes of random tokens.
 *
 * Caveat: KV is eventually consistent, so two writes landing within a second
 * or so in different locations can both pass the rev check. For small groups
 * editing by hand this is rare; the client re-reads after every write. If it
 * ever matters, move storage to a Durable Object (also on the free plan).
 */

import { DEFS_VERSION, isEvent, MAX_BATCH } from '../../src/analytics/events';
import { parseConfig } from '../../src/stats/config';
import type { StatsRead } from './stats';
import { indexReport, searchReport, type GscEnv } from './gsc';
import { fetchRates } from './rates';

export interface RateLimiter {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}

/** What the handler needs from the Stats Durable Object (see stats.ts). */
export interface StatsStub {
  add(day: string, names: string[], v?: number): Promise<void>;
  read(fromDay: string): Promise<StatsRead>;
}
export interface StatsNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): StatsStub;
}

export interface Env extends GscEnv {
  BLOBS: KVNamespace;
  /** Optional Workers rate-limiting binding. */
  WRITE_LIMITER?: RateLimiter;
  /** Optional: anonymous daily totals. Without it, nothing is counted. */
  STATS?: StatsNamespace;
  /** Separate limit for analytics beacons, so they never eat into save limits. */
  EVENT_LIMITER?: RateLimiter;
  /** Password for the stats page. A Worker secret, never in the repo. Without it, stats stay locked. */
  STATS_PASSWORD?: string;
  /** Private stats settings (targets, dated notes, thresholds) as JSON. A Worker secret; see src/stats/config.ts. */
  STATS_CONFIG?: string;
  /** Limits stats password attempts per IP. */
  STATS_LIMITER?: RateLimiter;
  /** Comma-separated origins allowed to call the API, e.g. "https://keyring.pages.dev". */
  ALLOWED_ORIGINS?: string;
  /** Tests only: stands in for fetch when calling outside sites (the ECB). */
  FETCH?: typeof fetch;
}

interface Meta {
  rev: number;
  /** sha256(writeToken) */
  w: string;
  /** sha256(ownerToken) */
  o: string;
}

export const MAX_BLOB_CHARS = 100 * 1024;
export const TTL_SECONDS = 30 * 24 * 60 * 60;
const ID_RE = /^[A-Za-z0-9_-]{22,64}$/;
const HASH_RE = /^[A-Za-z0-9_-]{43}$/;
const B64U_RE = /^[A-Za-z0-9_-]+$/;

const enc = new TextEncoder();

/* ---------- Anonymous daily totals ---------- */

export interface WaitUntil {
  waitUntil(p: Promise<unknown>): void;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Periods the stats page can ask for (twice the shown range, for comparisons), or days=all for everything kept. */
const STATS_RANGES = [14, 60, 180];

/** Compares hashes, so the check takes the same time however much of a guess is right. No password set = locked. */
async function passwordOk(given: string | null, expected: string | undefined): Promise<boolean> {
  // Spaces or a line break pasted around the password don't count.
  given = given?.trim() ?? null;
  expected = expected?.trim();
  if (!expected || !given || given.length > 200) return false;
  const [a, b] = await Promise.all([given, expected].map((x) => crypto.subtle.digest('SHA-256', enc.encode(x))));
  const x = new Uint8Array(a!), y = new Uint8Array(b!);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

/** Count events in the background. Never blocks or fails a request. */
function count(env: Env, ctx: WaitUntil | undefined, names: string[], v?: number) {
  if (!env.STATS || !names.length) return;
  const stub = env.STATS.get(env.STATS.idFromName('global'));
  const p = stub.add(today(), names, v).catch(() => {});
  if (ctx) ctx.waitUntil(p);
}

async function sha256(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  let s = '';
  for (const b of d) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Constant-time-ish string compare for hashes. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match, X-Owner-Token, X-Keyring-Open, X-Keyring-No-Count',
    'Access-Control-Expose-Headers': 'ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export async function handle(req: Request, env: Env, ctx?: WaitUntil): Promise<Response> {
  // The owner's own devices can ask not to be counted.
  if (req.headers.get('X-Keyring-No-Count') === '1') env = { ...env, STATS: undefined };
  const base = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...cors(req, env) };
  const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...base, ...extra } });
  const empty = (status: number, extra: Record<string, string> = {}) => new Response(null, { status, headers: { ...base, ...extra } });

  const url = new URL(req.url);

  // Analytics beacon: a batch of event names, nothing else.
  if (url.pathname === '/api/e') {
    if (req.method === 'OPTIONS') return empty(204);
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    // Respect Global Privacy Control and Do Not Track, even though nothing personal is sent.
    if (req.headers.get('Sec-GPC') === '1' || req.headers.get('DNT') === '1') return empty(204);
    if (env.EVENT_LIMITER) {
      const { success } = await env.EVENT_LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'unknown' });
      if (!success) return empty(204);
    }
    let body: { e?: unknown; v?: unknown };
    try {
      const text = await req.text();
      if (text.length > 4096) return empty(413);
      body = JSON.parse(text);
    } catch {
      return empty(400);
    }
    const names = Array.isArray(body.e) ? body.e.filter(isEvent).slice(0, MAX_BATCH) : [];
    // Only names and the event-list version (a small whole number, the same for everyone) are read.
    // Anything else in the body (older app versions sent search text) is ignored.
    const v = typeof body.v === 'number' && Number.isInteger(body.v) && body.v >= 1 && body.v <= DEFS_VERSION ? body.v : undefined;
    count(env, ctx, names, v);
    return empty(204);
  }

  // Exchange rates for costs in other currencies. The same for everyone; counts nothing.
  if (url.pathname === '/api/rates') {
    if (req.method !== 'GET') return json(405, { error: 'method_not_allowed' });
    const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    const fresh = new Request(`${url.origin}/__cache/rates-v1`);
    const lastGood = new Request(`${url.origin}/__cache/rates-last-good-v1`);
    const pub = { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600', ...cors(req, env) };
    const hit = await cache?.match(fresh);
    if (hit) return new Response(hit.body, { status: 200, headers: pub });
    const rates = await fetchRates(env.FETCH ?? fetch);
    if (rates) {
      const body = JSON.stringify(rates);
      if (cache) {
        const put = Promise.all([
          cache.put(fresh, new Response(body, { headers: { 'Cache-Control': 'public, max-age=21600' } })),
          cache.put(lastGood, new Response(body, { headers: { 'Cache-Control': 'public, max-age=604800' } })),
        ]);
        ctx?.waitUntil(put);
      }
      return new Response(body, { status: 200, headers: pub });
    }
    const stale = await cache?.match(lastGood);
    if (stale) return new Response(stale.body, { status: 200, headers: { ...pub, 'Cache-Control': 'public, max-age=600' } });
    return json(502, { error: 'rates_unavailable' });
  }

  // Private stats (keyring.site/stats): our anonymous daily totals, and Google Search Console.
  // Both need the password in X-Stats-Password, and are never cached in browsers.
  if (url.pathname === '/api/stats' || url.pathname === '/api/search' || url.pathname === '/api/search-index') {
    if (req.method !== 'GET') return json(405, { error: 'method_not_allowed' });
    if (env.STATS_LIMITER) {
      const { success } = await env.STATS_LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') ?? 'unknown' });
      if (!success) return json(429, { error: 'slow_down' }, { 'Retry-After': '60', 'Cache-Control': 'no-store' });
    }
    // Say plainly when no password is set on the server, so it isn't mistaken for a typo.
    if (!env.STATS_PASSWORD?.trim()) return json(401, { error: 'not_configured' }, { 'Cache-Control': 'no-store' });
    if (!(await passwordOk(req.headers.get('X-Stats-Password'), env.STATS_PASSWORD))) {
      return json(401, { error: 'locked' }, { 'Cache-Control': 'no-store' });
    }
    const priv = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

    if (url.pathname === '/api/search-index') {
      // Google's index status for our public pages only. Slow and rate-limited by Google: keep it for a day.
      const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
      const key = new Request(`${url.origin}/__cache/search-index-v1`);
      if (url.searchParams.get('fresh') !== '1') {
        const hit = await cache?.match(key);
        if (hit) return new Response(hit.body, { status: 200, headers: priv });
      }
      const report = await indexReport(env, env.FETCH ?? fetch);
      const body = JSON.stringify(report);
      if (cache && report.connected) ctx?.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } })));
      return new Response(body, { status: 200, headers: priv });
    }

    if (url.pathname === '/api/search') {
      // Google's numbers change once a day at most: keep a copy for 6 hours (this Worker's cache only).
      const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
      const key = new Request(`${url.origin}/__cache/search-console-v2`);
      if (url.searchParams.get('fresh') !== '1') {
        const hit = await cache?.match(key);
        if (hit) return new Response(hit.body, { status: 200, headers: priv });
      }
      const report = await searchReport(env, env.FETCH ?? fetch);
      const body = JSON.stringify(report);
      if (cache && report.connected) ctx?.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600' } })));
      return new Response(body, { status: 200, headers: priv });
    }

    if (!env.STATS) return json(404, { error: 'not_found' });
    const all = url.searchParams.get('days') === 'all';
    const days = STATS_RANGES.includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 60;
    let from = all ? '2000-01-01' : new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const data = await env.STATS.get(env.STATS.idFromName('global')).read(from);
    if (all) from = data.firstDay ?? data.days[0] ?? today();
    // Targets and dated notes: private settings, only ever sent with the password.
    const { config, warnings } = parseConfig(env.STATS_CONFIG);
    return new Response(JSON.stringify({ ...data, from, to: today(), config, configWarnings: warnings }), { status: 200, headers: priv });
  }

  const m = /^\/api\/blob\/([^/]+)$/.exec(url.pathname);
  if (!m) return json(404, { error: 'not_found' });
  if (req.method === 'OPTIONS') return empty(204);
  const id = m[1]!;
  if (!ID_RE.test(id)) return json(400, { error: 'bad_id' });

  if (req.method === 'GET') {
    const { value, metadata } = await env.BLOBS.getWithMetadata<Meta>(id);
    if (value === null || !metadata) {
      if (req.headers.get('X-Keyring-Open') === '1') count(env, ctx, ['group_missing']);
      return json(404, { error: 'not_found' });
    }
    // Count a group being opened (the app marks first loads; polling doesn't count).
    if (req.headers.get('X-Keyring-Open') === '1') count(env, ctx, ['group_opened']);
    const etag = `"${metadata.rev}"`;
    if (req.headers.get('If-None-Match') === etag) return empty(304, { ETag: etag });
    return json(200, { rev: metadata.rev, ciphertext: value }, { ETag: etag });
  }

  if (req.method === 'PUT' || req.method === 'DELETE') {
    if (env.WRITE_LIMITER) {
      const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await env.WRITE_LIMITER.limit({ key: ip });
      if (!success) {
        count(env, ctx, ['rate_limited']);
        return json(429, { error: 'slow_down' }, { 'Retry-After': '30' });
      }
    }
  }

  if (req.method === 'PUT') {
    const len = Number(req.headers.get('Content-Length') ?? 0);
    if (len > MAX_BLOB_CHARS + 1024) return json(413, { error: 'too_large' });
    let body: { baseRev?: unknown; ciphertext?: unknown; writeHash?: unknown; ownerHash?: unknown };
    try {
      const text = await req.text();
      if (text.length > MAX_BLOB_CHARS + 1024) return json(413, { error: 'too_large' });
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'bad_json' });
    }
    const { baseRev, ciphertext } = body;
    if (typeof baseRev !== 'number' || !Number.isInteger(baseRev) || baseRev < 0) return json(400, { error: 'bad_rev' });
    if (typeof ciphertext !== 'string' || !B64U_RE.test(ciphertext)) return json(400, { error: 'bad_ciphertext' });
    if (ciphertext.length > MAX_BLOB_CHARS) {
      count(env, ctx, ['save_too_large']);
      return json(413, { error: 'too_large' });
    }

    const current = await env.BLOBS.getWithMetadata<Meta>(id, { type: 'text' });
    const meta = current.value !== null ? current.metadata : null;

    let next: Meta;
    if (!meta) {
      // Create. The client supplies the hashes of its write and owner tokens.
      if (baseRev !== 0) return json(409, { error: 'conflict', rev: 0 });
      if (typeof body.writeHash !== 'string' || !HASH_RE.test(body.writeHash)) return json(400, { error: 'bad_write_hash' });
      if (typeof body.ownerHash !== 'string' || !HASH_RE.test(body.ownerHash)) return json(400, { error: 'bad_owner_hash' });
      next = { rev: 1, w: body.writeHash, o: body.ownerHash };
    } else {
      const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1];
      if (!token || !same(await sha256(token), meta.w)) return json(403, { error: 'forbidden' });
      if (baseRev !== meta.rev) {
        count(env, ctx, ['save_conflict']);
        return json(409, { error: 'conflict', rev: meta.rev });
      }
      next = { ...meta, rev: meta.rev + 1 };
    }
    // Every save resets the 30-day clock.
    await env.BLOBS.put(id, ciphertext, { metadata: next, expirationTtl: TTL_SECONDS });
    count(env, ctx, [meta ? 'group_saved' : 'group_created']);
    return json(200, { rev: next.rev }, { ETag: `"${next.rev}"` });
  }

  if (req.method === 'DELETE') {
    const { value, metadata } = await env.BLOBS.getWithMetadata<Meta>(id);
    if (value === null || !metadata) return empty(204); // already gone
    const token = req.headers.get('X-Owner-Token');
    if (!token || !same(await sha256(token), metadata.o)) return json(403, { error: 'forbidden' });
    await env.BLOBS.delete(id);
    count(env, ctx, ['group_ended']);
    return empty(204);
  }

  return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, PUT, DELETE, OPTIONS' });
}
