/**
 * Exchange rates for Split: the European Central Bank's daily reference rates.
 *
 * Every phone gets the same list, so asking for it says nothing about any group:
 * no amounts, no currencies, nothing from inside a group is sent. The ECB
 * publishes once a working day (around 16:00 CET); we keep a copy for a few hours,
 * and a last good copy for a week in case the ECB is unreachable.
 */

export const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export interface Rates {
  /** The day the rates are for, YYYY-MM-DD. */
  date: string;
  /** Units of each currency one euro buys. EUR is 1. */
  rates: Record<string, number>;
}

/** Read the ECB's daily XML. Returns null if it doesn't look right. */
export function parseEcb(xml: string): Rates | null {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) return null;
  const rates: Record<string, number> = { EUR: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const n = Number(m[2]);
    if (n > 0 && Number.isFinite(n)) rates[m[1]!] = n;
  }
  return Object.keys(rates).length > 10 ? { date, rates } : null;
}

type Fetch = typeof fetch;

/** Fresh rates from the ECB, or null if it can't be reached. */
export async function fetchRates(f: Fetch = fetch): Promise<Rates | null> {
  try {
    const res = await f(ECB_URL, { headers: { Accept: 'application/xml', 'User-Agent': 'keyring.site exchange rates' } });
    if (!res.ok) return null;
    return parseEcb(await res.text());
  } catch {
    return null;
  }
}
