import { describe, expect, it } from 'vitest';
import { parseEcb, ECB_URL } from './rates';
import { handle, type Env } from './handler';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
<gesmes:subject>Reference rates</gesmes:subject>
<Cube><Cube time='2026-12-02'>
<Cube currency='USD' rate='1.0512'/><Cube currency='JPY' rate='157.30'/><Cube currency='GBP' rate='0.8321'/>
<Cube currency='CHF' rate='0.9301'/><Cube currency='SEK' rate='11.512'/><Cube currency='NOK' rate='11.71'/>
<Cube currency='PLN' rate='4.27'/><Cube currency='CZK' rate='25.1'/><Cube currency='AUD' rate='1.62'/>
<Cube currency='CAD' rate='1.47'/><Cube currency='KRW' rate='1470.5'/>
</Cube></Cube></gesmes:Envelope>`;

describe('exchange rates', () => {
  it("reads the ECB's daily file", () => {
    const r = parseEcb(XML)!;
    expect(r.date).toBe('2026-12-02');
    expect(r.rates).toMatchObject({ EUR: 1, USD: 1.0512, JPY: 157.3, GBP: 0.8321 });
  });

  it('rejects something that is not the rates file', () => {
    expect(parseEcb('<html>Maintenance</html>')).toBeNull();
  });

  it('serves them at /api/rates, calling only the ECB, and says so when it cannot', async () => {
    const urls: string[] = [];
    const ok = (async (u: RequestInfo | URL) => (urls.push(String(u)), new Response(XML))) as typeof fetch;
    const res = await handle(new Request('https://k.site/api/rates'), { BLOBS: {} as KVNamespace, FETCH: ok } as Env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rates: Record<string, number> }).rates.GBP).toBe(0.8321);
    expect(urls).toEqual([ECB_URL]);

    const down = (async () => new Response('no', { status: 503 })) as typeof fetch;
    expect((await handle(new Request('https://k.site/api/rates'), { BLOBS: {} as KVNamespace, FETCH: down } as Env)).status).toBe(502);
  });
});
