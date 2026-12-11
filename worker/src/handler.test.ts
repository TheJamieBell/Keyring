import { describe, expect, it } from 'vitest';
import { handle, MAX_BLOB_CHARS, TTL_SECONDS, type Env } from './handler';
import { deriveKeys, newGroupId, newGroupKey, newOwnerToken, seal, sha256B64u } from '../../src/sync/crypto';

/** In-memory stand-in for Workers KV. Records TTLs so we can check them. */
function fakeKV() {
  const store = new Map<string, { value: string; metadata: unknown; ttl?: number }>();
  const kv = {
    store,
    async getWithMetadata(key: string) {
      const e = store.get(key);
      return { value: e?.value ?? null, metadata: e?.metadata ?? null };
    },
    async put(key: string, value: string, opts: { metadata?: unknown; expirationTtl?: number } = {}) {
      store.set(key, { value, metadata: opts.metadata, ttl: opts.expirationTtl });
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return kv;
}

async function setup() {
  const kv = fakeKV();
  const env = { BLOBS: kv, ALLOWED_ORIGINS: 'https://keyring.pages.dev' } as unknown as Env;
  const id = newGroupId();
  const keys = await deriveKeys(id, newGroupKey());
  const owner = newOwnerToken();
  const call = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
    handle(new Request(`https://api.example/api/blob/${id}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  const create = async () =>
    call('PUT', { baseRev: 0, ciphertext: await seal(keys, { n: 0 }), writeHash: await sha256B64u(keys.writeToken), ownerHash: await sha256B64u(owner) });
  const auth = { Authorization: `Bearer ${keys.writeToken}` };
  return { kv, env, id, keys, owner, call, create, auth };
}

describe('worker', () => {
  it('creates, reads and stores only ciphertext with a 30-day TTL', async () => {
    const t = await setup();
    expect((await t.create()).status).toBe(200);
    const got = await t.call('GET');
    expect(got.status).toBe(200);
    const body = (await got.json()) as { rev: number; ciphertext: string };
    expect(body.rev).toBe(1);
    const stored = t.kv.store.get(t.id)!;
    expect(stored.ttl).toBe(TTL_SECONDS);
    expect(stored.value).toBe(body.ciphertext);
    expect(JSON.stringify(stored)).not.toContain(t.keys.writeToken);
    expect(JSON.stringify(stored)).not.toContain(t.owner);
  });

  it('returns 304 when polling an unchanged blob', async () => {
    const t = await setup();
    await t.create();
    expect((await t.call('GET', undefined, { 'If-None-Match': '"1"' })).status).toBe(304);
  });

  it('requires the write token and the current rev to update', async () => {
    const t = await setup();
    await t.create();
    const ct = await seal(t.keys, { n: 1 });
    expect((await t.call('PUT', { baseRev: 1, ciphertext: ct })).status).toBe(403);
    expect((await t.call('PUT', { baseRev: 1, ciphertext: ct }, { Authorization: 'Bearer nope' })).status).toBe(403);
    const ok = await t.call('PUT', { baseRev: 1, ciphertext: ct }, t.auth);
    expect(await ok.json()).toEqual({ rev: 2 });
    const stale = await t.call('PUT', { baseRev: 1, ciphertext: ct }, t.auth);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'conflict', rev: 2 });
  });

  it('refuses to create over an existing group without the write token', async () => {
    const t = await setup();
    await t.create();
    expect((await t.create()).status).toBe(403);
  });

  it('only the owner token can delete', async () => {
    const t = await setup();
    await t.create();
    expect((await t.call('DELETE', undefined, { 'X-Owner-Token': t.keys.writeToken })).status).toBe(403);
    expect((await t.call('DELETE', undefined, { 'X-Owner-Token': t.owner })).status).toBe(204);
    expect((await t.call('GET')).status).toBe(404);
  });

  it('rejects oversized blobs, bad ids and junk', async () => {
    const t = await setup();
    const big = 'A'.repeat(MAX_BLOB_CHARS + 1);
    expect((await t.call('PUT', { baseRev: 0, ciphertext: big })).status).toBe(413);
    expect((await t.call('PUT', { baseRev: 0, ciphertext: 'not base64!' })).status).toBe(400);
    const bad = await handle(new Request('https://api.example/api/blob/short'), t.env);
    expect(bad.status).toBe(400);
  });

  it('applies the rate limiter to writes', async () => {
    const t = await setup();
    (t.env as { WRITE_LIMITER?: unknown }).WRITE_LIMITER = { limit: async () => ({ success: false }) };
    expect((await t.create()).status).toBe(429);
    expect((await t.call('GET')).status).toBe(404);
  });

  it('only sends CORS headers to allowed origins', async () => {
    const t = await setup();
    const ok = await handle(new Request(`https://api.example/api/blob/${t.id}`, { method: 'OPTIONS', headers: { Origin: 'https://keyring.pages.dev' } }), t.env);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://keyring.pages.dev');
    const no = await handle(new Request(`https://api.example/api/blob/${t.id}`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), t.env);
    expect(no.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('anonymous analytics', () => {
  function statsEnv() {
    const added: { day: string; names: string[] }[] = [];
    const stub = {
      add: async (day: string, names: string[]) => void added.push({ day, names }),
      read: async () => ({ days: ['2026-12-01'], counts: { group_created: { '2026-12-01': 2 } } }),
    };
    const env = { BLOBS: fakeKV(), STATS: { idFromName: () => 'g', get: () => stub } } as unknown as Env;
    return { env, added };
  }
  const beacon = (env: Env, body: unknown, headers: Record<string, string> = {}) =>
    handle(new Request('https://k.site/api/e', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env);

  it('counts only known event names, and ignores any text sent with them', async () => {
    const { env, added } = statsEnv();
    const res = await beacon(env, { e: ['cost_added_quick', 'hello', 'tool_want:pdf', 'cost_added_quick'], q: 'rota for flatmates' });
    expect(res.status).toBe(204);
    expect(added).toEqual([{ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), names: ['cost_added_quick', 'tool_want:pdf', 'cost_added_quick'] }]);
    expect(JSON.stringify(added)).not.toContain('flatmates');
  });

  it('ignores junk bodies', async () => {
    const { env, added } = statsEnv();
    await beacon(env, 'not json');
    await beacon(env, { e: ['nope'] });
    expect(added).toHaveLength(0);
  });

  it('respects Global Privacy Control and Do Not Track', async () => {
    const { env, added } = statsEnv();
    await beacon(env, { e: ['home_view'] }, { 'Sec-GPC': '1' });
    await beacon(env, { e: ['home_view'] }, { DNT: '1' });
    expect(added).toHaveLength(0);
  });

  it('counts groups created, opened and ended on the server, never polling', async () => {
    const { env, added } = statsEnv();
    const id = newGroupId();
    const keys = await deriveKeys(id, newGroupKey());
    const owner = newOwnerToken();
    const call = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
      handle(new Request(`https://k.site/api/blob/${id}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    await call('PUT', { baseRev: 0, ciphertext: await seal(keys, { a: 1 }), writeHash: await sha256B64u(keys.writeToken), ownerHash: await sha256B64u(owner) });
    await call('GET', undefined, { 'X-Keyring-Open': '1' });
    await call('GET', undefined, { 'If-None-Match': '"1"' });
    await call('GET');
    await call('DELETE', undefined, { 'X-Keyring-Open': '1', 'X-Owner-Token': owner });
    expect(added.map((a) => a.names[0])).toEqual(['group_created', 'group_opened', 'group_ended']);
    // Nothing that identifies the group is ever passed to the counter.
    expect(JSON.stringify(added)).not.toContain(id);
  });

  it('stats need the password, are never cached, and are limited to set periods', async () => {
    const { env } = statsEnv();
    env.STATS_PASSWORD = 'pw-for-tests';
    const get = (q: string, pw?: string) => handle(new Request(`https://k.site/api/stats${q}`, { headers: pw ? { 'X-Stats-Password': pw } : {} }), env);
    expect((await get('?days=60')).status).toBe(401);
    expect((await get('?days=60', 'wrong')).status).toBe(401);
    expect((await get('?days=60', '  pw-for-tests\n')).status).toBe(200);
    const ok = await get('?days=60', 'pw-for-tests');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('private, no-store');
    const body = (await ok.json()) as { counts: object; searches?: unknown };
    expect(body.counts).toEqual({ group_created: { '2026-12-01': 2 } });
    expect(body.searches).toBeUndefined();
    const odd = (await (await get('?days=9999', 'pw-for-tests')).json()) as { from: string; to: string };
    expect((Date.parse(odd.to) - Date.parse(odd.from)) / 86_400_000).toBe(59);
    expect((await handle(new Request('https://k.site/api/stats', { method: 'POST' }), env)).status).toBe(405);
  });

  it('stats stay locked when no password is set', async () => {
    const { env } = statsEnv();
    const r = await handle(new Request('https://k.site/api/stats', { headers: { 'X-Stats-Password': 'x' } }), env);
    expect(await r.json()).toEqual({ error: 'not_configured' });
    expect((await handle(new Request('https://k.site/api/stats', { headers: { 'X-Stats-Password': '' } }), env)).status).toBe(401);
    expect((await handle(new Request('https://k.site/api/stats', { headers: { 'X-Stats-Password': 'undefined' } }), env)).status).toBe(401);
  });

  it('limits password attempts', async () => {
    const { env } = statsEnv();
    env.STATS_PASSWORD = 'pw-for-tests';
    env.STATS_LIMITER = { limit: async () => ({ success: false }) };
    expect((await handle(new Request('https://k.site/api/stats', { headers: { 'X-Stats-Password': 'pw-for-tests' } }), env)).status).toBe(429);
  });
});

describe('growth dashboard endpoints', () => {
  function env(extra: Partial<Env> = {}) {
    const added: { names: string[]; v?: number }[] = [];
    let readFrom = '';
    const stub = {
      add: async (_d: string, names: string[], v?: number) => void added.push({ names, v }),
      read: async (from: string) => {
        readFrom = from;
        return { days: ['2026-12-02'], counts: { home_view: { '2026-12-02': 3 } }, firstDay: '2026-12-02', versions: { '2': '2026-12-12' } };
      },
    };
    const e = { BLOBS: fakeKV(), STATS: { idFromName: () => 'g', get: () => stub }, STATS_PASSWORD: 'pw', ...extra } as unknown as Env;
    return { e, added, from: () => readFrom };
  }
  const beacon = (e: Env, body: unknown) => handle(new Request('https://k.site/api/e', { method: 'POST', body: JSON.stringify(body) }), e);

  it('stores the event-list version only when it is a small whole number we know', async () => {
    const { e, added } = env();
    await beacon(e, { e: ['home_view'], v: 2 });
    await beacon(e, { e: ['home_view'], v: 999 });
    await beacon(e, { e: ['home_view'], v: '2' });
    await beacon(e, { e: ['home_view'], v: 1.5 });
    expect(added.map((a) => a.v)).toEqual([2, undefined, undefined, undefined]);
  });

  it('rejects disallowed names, arbitrary campaign values and anything personal', async () => {
    const { e, added } = env();
    await beacon(e, { e: ['campaign:summer-sale-9f2a', 'campaign:jamie@example.com', 'arrived_to:search./g/abc', 'qr_made:https://example.com', 'tool_from:split.sidebar', 'campaign:other', 'qr_made:wifi'], q: 'MyWifiPassword' });
    expect(added).toEqual([{ names: ['campaign:other', 'qr_made:wifi'], v: undefined }]);
    expect(JSON.stringify(added)).not.toMatch(/summer|jamie|example|Wifi/);
  });

  it('days=all reads everything kept and starts at the first stored day', async () => {
    const { e, from } = env();
    const res = await handle(new Request('https://k.site/api/stats?days=all', { headers: { 'X-Stats-Password': 'pw' } }), e);
    const body = (await res.json()) as { from: string; versions: Record<string, string> };
    expect(from()).toBe('2000-01-01');
    expect(body.from).toBe('2026-12-02');
    expect(body.versions).toEqual({ '2': '2026-12-12' });
  });

  it('private settings come only with the password, and bad settings give warnings, not errors', async () => {
    const cfg = JSON.stringify({ targets: [{ metric: 'outside_visits', target: 500, from: '2026-12-01', to: '2026-12-31' }], annotations: [{ date: '2026-12-07', kind: 'launch', text: 'Secret launch plan' }] });
    const { e } = env({ STATS_CONFIG: cfg });
    const locked = await handle(new Request('https://k.site/api/stats?days=all'), e);
    expect(locked.status).toBe(401);
    expect(await locked.text()).not.toContain('Secret launch plan');
    const ok = (await (await handle(new Request('https://k.site/api/stats?days=all', { headers: { 'X-Stats-Password': 'pw' } }), e)).json()) as { config: { targets: unknown[]; annotations: { text: string }[] }; configWarnings: string[] };
    expect(ok.config.targets).toHaveLength(1);
    expect(ok.config.annotations[0]!.text).toBe('Secret launch plan');
    const bad = env({ STATS_CONFIG: '{oops' });
    const b = (await (await handle(new Request('https://k.site/api/stats', { headers: { 'X-Stats-Password': 'pw' } }), bad.e)).json()) as { configWarnings: string[] };
    expect(b.configWarnings[0]).toMatch(/not valid JSON/);
  });

  it('search and index status need the password too', async () => {
    const { e } = env();
    for (const path of ['/api/search', '/api/search-index']) {
      expect((await handle(new Request(`https://k.site${path}`), e)).status).toBe(401);
      expect((await handle(new Request(`https://k.site${path}`, { headers: { 'X-Stats-Password': 'nope' } }), e)).status).toBe(401);
      const ok = await handle(new Request(`https://k.site${path}`, { headers: { 'X-Stats-Password': 'pw' } }), e);
      expect(ok.status).toBe(200);
      expect(ok.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await ok.json()).toEqual({ connected: false, reason: 'not_set' });
    }
  });
});

describe("don't count this device", () => {
  it('skips all counting for requests marked X-Keyring-No-Count', async () => {
    const added: string[][] = [];
    const stub = { add: async (_d: string, names: string[]) => void added.push(names), read: async () => ({ days: [], counts: {} }) };
    const env = { BLOBS: fakeKV(), STATS: { idFromName: () => 'g', get: () => stub } } as unknown as Env;
    const id = newGroupId();
    const keys = await deriveKeys(id, newGroupKey());
    const h = { 'X-Keyring-No-Count': '1' };
    await handle(new Request(`https://k.site/api/blob/${id}`, { method: 'PUT', headers: h, body: JSON.stringify({ baseRev: 0, ciphertext: await seal(keys, { a: 1 }), writeHash: await sha256B64u(keys.writeToken), ownerHash: await sha256B64u(newOwnerToken()) }) }), env);
    await handle(new Request(`https://k.site/api/blob/${id}`, { headers: { ...h, 'X-Keyring-Open': '1' } }), env);
    await handle(new Request('https://k.site/api/e', { method: 'POST', headers: h, body: JSON.stringify({ e: ['home_view'] }) }), env);
    expect(added).toEqual([]);
    // Without the header, the same open is counted.
    await handle(new Request(`https://k.site/api/blob/${id}`, { headers: { 'X-Keyring-Open': '1' } }), env);
    expect(added).toEqual([['group_opened']]);
  });
});
