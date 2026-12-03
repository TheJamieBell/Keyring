/**
 * Currencies for Keyring Split.
 *
 * A group has one currency (the one balances are worked out in). A cost can be
 * paid in another currency: it's converted to the group's currency when it's
 * added, and the rate used is stored with it, so balances never shift later
 * when rates move.
 *
 * Amounts are integer minor units of their own currency: pence for GBP,
 * cents for EUR, whole yen for JPY (no decimals).
 */

/** Currencies a cost can be in. These are the ones the European Central Bank publishes daily rates for. */
export const CURRENCIES: Record<string, string> = {
  GBP: 'Pound sterling',
  EUR: 'Euro',
  USD: 'US dollar',
  AUD: 'Australian dollar',
  BRL: 'Brazilian real',
  CAD: 'Canadian dollar',
  CHF: 'Swiss franc',
  CNY: 'Chinese yuan',
  CZK: 'Czech koruna',
  DKK: 'Danish krone',
  HKD: 'Hong Kong dollar',
  HUF: 'Hungarian forint',
  IDR: 'Indonesian rupiah',
  ILS: 'Israeli shekel',
  INR: 'Indian rupee',
  ISK: 'Icelandic króna',
  JPY: 'Japanese yen',
  KRW: 'South Korean won',
  MXN: 'Mexican peso',
  MYR: 'Malaysian ringgit',
  NOK: 'Norwegian krone',
  NZD: 'New Zealand dollar',
  PHP: 'Philippine peso',
  PLN: 'Polish złoty',
  RON: 'Romanian leu',
  SEK: 'Swedish krona',
  SGD: 'Singapore dollar',
  THB: 'Thai baht',
  TRY: 'Turkish lira',
  ZAR: 'South African rand',
};

export const isCurrency = (code: string): boolean => code in CURRENCIES;

const digitCache = new Map<string, number>();
/** How many decimal places a currency uses: 2 for GBP, 0 for JPY. */
export function digits(code: string): number {
  let d = digitCache.get(code);
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en-GB', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      d = 2;
    }
    digitCache.set(code, d);
  }
  return d;
}

/**
 * Group currencies: the ones with pence-style decimals, so everything that works
 * out balances in minor units keeps working unchanged.
 */
export const GROUP_CURRENCIES = Object.keys(CURRENCIES).filter((c) => digits(c) === 2);

/** Daily reference rates: how many of each currency one euro buys. EUR is 1. */
export interface Rates {
  /** The day the rates are for, YYYY-MM-DD. */
  date: string;
  rates: Record<string, number>;
}

/** How many units of `to` one unit of `from` buys, or null if either is missing. */
export function crossRate(r: Rates, from: string, to: string): number | null {
  if (from === to) return 1;
  const a = from === 'EUR' ? 1 : r.rates[from];
  const b = to === 'EUR' ? 1 : r.rates[to];
  if (!a || !b) return null;
  return b / a;
}

/** Convert an amount in `from` minor units to `to` minor units at `rate` (units of `to` per unit of `from`). */
export function convert(minor: number, from: string, to: string, rate: number): number {
  const value = minor / 10 ** digits(from);
  return Math.round(value * rate * 10 ** digits(to));
}

/** The rate implied by two amounts, e.g. €48.00 that came to £41.30 on a bank statement. */
export function impliedRate(fromMinor: number, from: string, toMinor: number, to: string): number {
  return toMinor / 10 ** digits(to) / (fromMinor / 10 ** digits(from));
}

/** "0.8605" style: enough figures to be useful for any pair (1 JPY = 0.005312 GBP). */
export function formatRate(rate: number): string {
  if (rate >= 100) return rate.toFixed(2);
  if (rate >= 1) return rate.toFixed(4);
  return rate.toPrecision(4);
}

/* ---------- Typed currency, for quick add ---------- */

const SYMBOLS: Record<string, string> = { '£': 'GBP', '€': 'EUR', '¥': 'JPY', '₩': 'KRW', '₹': 'INR', '฿': 'THB', '₺': 'TRY', '₪': 'ILS', zł: 'PLN' };
const WORDS: Record<string, string> = {
  pound: 'GBP', pounds: 'GBP', quid: 'GBP',
  euro: 'EUR', euros: 'EUR',
  dollar: 'USD', dollars: 'USD', bucks: 'USD',
  yen: 'JPY', won: 'KRW', baht: 'THB', rupees: 'INR', rupee: 'INR', francs: 'CHF', franc: 'CHF',
  zloty: 'PLN', złoty: 'PLN', forint: 'HUF', krona: 'SEK', kronor: 'SEK', krone: 'NOK', kroner: 'NOK', lira: 'TRY', rand: 'ZAR', ringgit: 'MYR', pesos: 'MXN', peso: 'MXN',
};
/** Dollar-using group currencies: in an AUD group, "$20" means AUD. */
const DOLLARS = new Set(['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD']);

/** The currency a typed symbol, code or word means, or null. */
export function currencyFromToken(token: string, groupCurrency: string): string | null {
  const t = token.trim();
  if (!t) return null;
  if (t === '$') return DOLLARS.has(groupCurrency) ? groupCurrency : 'USD';
  if (SYMBOLS[t]) return SYMBOLS[t]!;
  const up = t.toUpperCase();
  if (/^[A-Z]{3}$/.test(up) && isCurrency(up) && up !== 'TRY') return up; // "try" is too common a word
  const w = WORDS[t.toLowerCase()];
  if (w === 'USD' && DOLLARS.has(groupCurrency)) return groupCurrency;
  return w ?? null;
}

/** The symbols the amount parser should strip, as a character class body. */
export const SYMBOL_CHARS = '£$€¥₩₹฿₺₪';

/** A sensible group currency for this phone, from its region setting. Falls back to GBP. */
export function localCurrency(locale = typeof navigator === 'undefined' ? 'en-GB' : navigator.language): string {
  const region = (/[-_]([A-Za-z]{2})\b/.exec(locale)?.[1] ?? '').toUpperCase();
  const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');
  const BY_REGION: Record<string, string> = {
    GB: 'GBP', US: 'USD', AU: 'AUD', CA: 'CAD', NZ: 'NZD', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK',
    HU: 'HUF', RO: 'RON', SG: 'SGD', HK: 'HKD', ZA: 'ZAR', MX: 'MXN', BR: 'BRL', IN: 'INR', IL: 'ILS', MY: 'MYR', PH: 'PHP', TH: 'THB', TR: 'TRY', CN: 'CNY',
  };
  const c = EURO.includes(region) ? 'EUR' : BY_REGION[region];
  return c && GROUP_CURRENCIES.includes(c) ? c : 'GBP';
}
