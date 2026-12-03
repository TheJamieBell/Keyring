/** Money helpers. All amounts are integer minor units (pence). */
import { digits } from './currency';

/**
 * Split `total` into `n` equal integer shares that add back up exactly.
 * The leftover pennies go one each to the first shares, so the order of the
 * people passed in decides who pays the extra penny. Callers pass a stable order.
 */
export function splitEvenly(total: number, n: number): number[] {
  if (!Number.isInteger(total)) throw new Error('total must be whole minor units');
  if (n <= 0) return [];
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / n);
  let extra = abs - base * n;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(sign * (base + (extra > 0 ? 1 : 0)));
    if (extra > 0) extra--;
  }
  return out;
}

/**
 * Parse a typed amount like "48", "£12.50", "12.5", "1,200" into minor units
 * (pence by default). `places` is the currency's decimals: 2 for most, 0 for yen.
 * Returns null if it isn't a valid amount.
 */
export function parseAmount(text: string, places = 2): number | null {
  let cleaned = text.trim().replace(/^[£$€¥₩₹฿₺₪]\s?/, '').replace(/\s?[£$€¥₩₹฿₺₪]$/, '');
  // "12,50" is a decimal comma; "1,200" is a thousands separator.
  cleaned = places > 0 && /^\d+,\d{1,2}$/.test(cleaned) ? cleaned.replace(',', '.') : cleaned.replace(/,(?=\d{3}\b)/g, '');
  const re = places > 0 ? new RegExp(`^\\d+(\\.\\d{1,${places}})?$`) : /^\d+$/;
  if (!re.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 10 ** places + (places ? Number(frac.padEnd(places, '0')) : 0);
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Format minor units for display, e.g. 4850 → "£48.50", 3000 JPY → "¥3,000". Whole amounts drop the ".00". */
export function formatMoney(minor: number, currency = 'GBP', locale = 'en-GB'): string {
  const places = digits(currency);
  const scale = 10 ** places;
  const whole = minor % scale === 0;
  const key = `${locale}|${currency}|${whole}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: whole ? 0 : places,
      maximumFractionDigits: places,
    });
    formatters.set(key, f);
  }
  return f.format(minor / scale);
}

/** Minor units as a plain number to put back in an input: 4850 → "48.50", 3000 JPY → "3000". */
export function toInput(minor: number, places = 2): string {
  return (minor / 10 ** places).toFixed(places);
}
