/**
 * Exchange rates from Keyring's own server (the ECB's daily reference rates).
 * The same list for everyone: nothing about the group is sent.
 * Fetched once per page load at most, and only when a cost in another currency is entered.
 */
import type { Rates } from '../core/currency';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
let pending: Promise<Rates | null> | null = null;

export function loadRates(): Promise<Rates | null> {
  pending ??= fetch(`${BASE}/api/rates`, { referrerPolicy: 'no-referrer' })
    .then((r) => (r.ok ? (r.json() as Promise<Rates>) : null))
    .then((r) => (r && typeof r.date === 'string' && r.rates ? r : null))
    .catch(() => null)
    .then((r) => {
      if (!r) pending = null; // try again next time
      return r;
    });
  return pending;
}
