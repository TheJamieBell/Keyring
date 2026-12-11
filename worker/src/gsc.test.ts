import { describe, expect, it } from 'vitest';
import { PUBLIC_PATHS, indexReport, searchReport, signedAssertion } from './gsc';
import { handle, type Env } from './handler';

async function testKey() {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\n')}\n-----END PRIVATE KEY-----\n`;
  return { pem, publicKey: pair.publicKey };
}

const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** A pretend Google: token endpoint, property list and search analytics. */
function fakeGoogle(opts: { sites?: string[]; tokenStatus?: number; queryStatus?: number } = {}) {
  const calls: { url: string; body?: string }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body as string | undefined });
    const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    if (url.includes('oauth2')) return opts.tokenStatus ? new Response('no', { status: opts.tokenStatus }) : ok({ access_token: 'tok' });
    if (url.endsWith('/sites')) return ok({ siteEntry: (opts.sites ?? ['https://keyring.site/', 'sc-domain:keyring.site']).map((siteUrl) => ({ siteUrl })) });
    if (opts.queryStatus) return new Response('no', { status: opts.queryStatus });
    if (url.includes('urlInspection')) {
      const b = JSON.parse(init!.body as string) as { inspectionUrl: string };
      return b.inspectionUrl.endsWith('/privacy')
        ? new Response('no', { status: 429 })
        : ok({ inspectionResult: { indexStatusResult: { verdict: 'PASS', coverageState: 'Submitted and indexed', googleCanonical: b.inspectionUrl, lastCrawlTime: '2026-12-09T03:00:00Z' } } });
    }
    const body = JSON.parse(init!.body as string) as { dimensions: string[]; startDate: string };
    const prev = body.startDate < '2026-11-05';
    const d = body.dimensions.join(',');
    if (d === '') return ok({ rows: [{ keys: [], clicks: prev ? 1 : 4, impressions: prev ? 50 : 200, ctr: 0.02, position: 18 }] });
    if (d === 'query,page') return ok({ rows: [{ keys: ['free qr code generator', 'https://keyring.site/qr'], clicks: 1, impressions: 90, ctr: 0.011, position: prev ? 30 : 12 }] });
    if (d === 'page') return ok({ rows: [{ keys: ['https://keyring.site/qr'], clicks: 3, impressions: 120, ctr: 0.025, position: 14 }] });
    if (d === 'date') return ok({ rows: [{ keys: ['2026-12-01'], clicks: 1, impressions: 9, ctr: 0.1, position: 10 }], metadata: { first_incomplete_date: '2026-12-01' } });
    if (d === 'query') return ok({ rows: prev ? [{ keys: ['old search'], clicks: 0, impressions: 7, ctr: 0, position: 40 }] : [{ keys: ['free qr code generator'], clicks: 1, impressions: 95, ctr: 0.01, position: 12 }] });
    return ok({ rows: [{ keys: ['gbr'], clicks: 3, impressions: 150, ctr: 0.02, position: 15 }] });
  }) as typeof fetch;
  return { f, calls };
}

describe('Search Console', () => {
  it('signs a read-only request that Google can verify', async () => {
    const { pem, publicKey } = await testKey();
    const jwt = await signedAssertion('bot@proj.iam.gserviceaccount.com', pem, 1_800_000_000);
    const [h, c, sig] = jwt.split('.') as [string, string, string];
    const claims = JSON.parse(new TextDecoder().decode(fromB64u(c)));
    expect(claims).toMatchObject({ iss: 'bot@proj.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/webmasters.readonly', exp: 1_800_003_600 });
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, fromB64u(sig), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });

  it('says what is missing instead of failing', async () => {
    expect(await searchReport({})).toEqual({ connected: false, reason: 'not_set' });
    expect((await searchReport({ GSC_SERVICE_ACCOUNT: 'nope' })).connected).toBe(false);
    const { pem } = await testKey();
    const key = JSON.stringify({ client_email: 'bot@x.iam.gserviceaccount.com', private_key: pem });
    expect(await searchReport({ GSC_SERVICE_ACCOUNT: key }, fakeGoogle({ tokenStatus: 400 }).f)).toMatchObject({ connected: false, reason: 'auth', account: 'bot@x.iam.gserviceaccount.com' });
    expect(await searchReport({ GSC_SERVICE_ACCOUNT: key }, fakeGoogle({ sites: [] }).f)).toMatchObject({ connected: false, reason: 'no_site' });
    expect(await searchReport({ GSC_SERVICE_ACCOUNT: key }, fakeGoogle({ queryStatus: 403 }).f)).toMatchObject({ connected: false, reason: 'no_site' });
  });

  it('builds the report: two 28-day periods, queries with their page and last period position', async () => {
    const { pem } = await testKey();
    const { f, calls } = fakeGoogle();
    const r = await searchReport({ GSC_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'bot@x', private_key: pem }) }, f, new Date('2026-12-03T10:00:00Z'));
    if (!r.connected) throw new Error('expected a report');
    expect(r.site).toBe('sc-domain:keyring.site');
    expect([r.from, r.to, r.prevFrom, r.prevTo]).toEqual(['2026-11-05', '2026-12-02', '2026-10-08', '2026-11-04']);
    expect(r.totals.impressions).toBe(200);
    expect(r.prevTotals.impressions).toBe(50);
    expect(r.queries[0]).toMatchObject({ query: 'free qr code generator', page: 'https://keyring.site/qr', position: 12, prevPosition: 30 });
    expect(r.pages[0]).toMatchObject({ page: 'https://keyring.site/qr', prevImpressions: 120 });
    expect(r.countries[0]!.country).toBe('gbr');
    // 7- and 90-day windows, Google's provisional day, search-only totals and lost searches.
    expect([r.week.from, r.week.to, r.week.prevTo]).toEqual(['2026-11-26', '2026-12-02', '2026-11-25']);
    expect([r.quarter.from, r.quarter.prevTo]).toEqual(['2026-09-04', '2026-09-03']);
    expect(r.firstIncompleteDate).toBe('2026-12-01');
    expect(r.queryTotals[0]).toMatchObject({ query: 'free qr code generator', impressions: 95, prevImpressions: 0 });
    expect(r.lostQueries).toEqual([{ query: 'old search', prevImpressions: 7, prevClicks: 0 }]);
    // Every request is a read-only Search Analytics query.
    for (const c of calls.filter((x) => x.url.includes('searchAnalytics'))) expect(JSON.parse(c.body!).dataState).toBe('all');
    // Only read-only Search Console addresses are ever called.
    for (const c of calls) expect(c.url).toMatch(/^https:\/\/(oauth2|searchconsole)\.googleapis\.com\//);
  });

  it('is behind the stats password', async () => {
    const env = { BLOBS: {} as KVNamespace, STATS_PASSWORD: 'pw' } as Env;
    expect((await handle(new Request('https://k.site/api/search'), env)).status).toBe(401);
    const ok = await handle(new Request('https://k.site/api/search', { headers: { 'X-Stats-Password': 'pw' } }), env);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await ok.json()).toEqual({ connected: false, reason: 'not_set' });
  });
});

describe('index status', () => {
  it('inspects only the public pages, read-only, and survives a page Google refuses', async () => {
    const { pem } = await testKey();
    const { f, calls } = fakeGoogle();
    const r = await indexReport({ GSC_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'bot@x', private_key: pem }) }, f, [...PUBLIC_PATHS, '/g/someGroupId']);
    if (!r.connected) throw new Error('expected a report');
    const inspected = calls.filter((c) => c.url.includes('urlInspection')).map((c) => JSON.parse(c.body!).inspectionUrl as string);
    expect(inspected.length).toBe(PUBLIC_PATHS.length);
    expect(inspected.some((u) => u.includes('/g/'))).toBe(false);
    expect(r.rows.find((x) => x.path === '/')).toMatchObject({ verdict: 'PASS', googleCanonical: 'https://keyring.site/' });
    expect(r.rows.find((x) => x.path === '/privacy')).toMatchObject({ verdict: 'unavailable' });
    // Never submits URLs or asks for indexing: only inspect and read-only endpoints.
    for (const c of calls) expect(c.url).toMatch(/^https:\/\/(oauth2\.googleapis\.com\/token|searchconsole\.googleapis\.com\/(webmasters\/v3\/sites|v1\/urlInspection\/index:inspect))/);
  });
});
