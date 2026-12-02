/** Money helpers. All amounts are integer minor units (pence). */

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

/** Parse a typed amount like "48", "£12.50", "12.5", "1,200" into pence. Returns null if not a valid amount. */
export function parseAmount(text: string): number | null {
  let cleaned = text.trim().replace(/^[£$€]/, '');
  // "12,50" is a decimal comma; "1,200" is a thousands separator.
  cleaned = /^\d+,\d{1,2}$/.test(cleaned) ? cleaned.replace(',', '.') : cleaned.replace(/,(?=\d{3}\b)/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Format pence for display, e.g. 4850 → "£48.50". Whole amounts drop the ".00". */
export function formatMoney(pence: number, currency = 'GBP', locale = 'en-GB'): string {
  const whole = pence % 100 === 0;
  const key = `${locale}|${currency}|${whole}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    });
    formatters.set(key, f);
  }
  return f.format(pence / 100);
}
