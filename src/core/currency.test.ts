import { describe, expect, it } from 'vitest';
import { convert, crossRate, digits, formatRate, GROUP_CURRENCIES, impliedRate } from './currency';
import { formatMoney, parseAmount, toInput } from './money';

const rates = { date: '2026-12-02', rates: { EUR: 1, GBP: 0.8321, USD: 1.0512, JPY: 157.3 } };

describe('currencies', () => {
  it('knows which currencies have no pence', () => {
    expect(digits('GBP')).toBe(2);
    expect(digits('JPY')).toBe(0);
    expect(digits('KRW')).toBe(0);
    expect(GROUP_CURRENCIES).toContain('EUR');
    expect(GROUP_CURRENCIES).not.toContain('JPY');
  });

  it('works out cross rates from euro rates', () => {
    expect(crossRate(rates, 'EUR', 'GBP')).toBeCloseTo(0.8321, 6);
    expect(crossRate(rates, 'USD', 'GBP')).toBeCloseTo(0.8321 / 1.0512, 6);
    expect(crossRate(rates, 'GBP', 'GBP')).toBe(1);
    expect(crossRate(rates, 'XYZ', 'GBP')).toBeNull();
  });

  it('converts between minor units, rounding to the nearest penny', () => {
    expect(convert(4800, 'EUR', 'GBP', 0.8321)).toBe(3994); // €48.00 → £39.94
    expect(convert(3000, 'JPY', 'GBP', 0.8321 / 157.3)).toBe(1587); // ¥3,000 → £15.87
    expect(convert(1000, 'GBP', 'JPY', 157.3 / 0.8321)).toBe(1890); // £10 → ¥1,890
  });

  it("finds the rate from what the bank charged", () => {
    expect(impliedRate(4800, 'EUR', 4130, 'GBP')).toBeCloseTo(0.86042, 4);
    expect(convert(4800, 'EUR', 'GBP', impliedRate(4800, 'EUR', 4130, 'GBP'))).toBe(4130);
  });

  it('shows rates with useful precision', () => {
    expect(formatRate(0.8321)).toBe('0.8321');
    expect(formatRate(0.00529)).toBe('0.005290');
    expect(formatRate(1.2345678)).toBe('1.2346');
    expect(formatRate(189.04)).toBe('189.04');
  });
});

describe('money in any currency', () => {
  it('parses whole-unit currencies', () => {
    expect(parseAmount('3000', 0)).toBe(3000);
    expect(parseAmount('3,000', 0)).toBe(3000);
    expect(parseAmount('¥3000', 0)).toBe(3000);
    expect(parseAmount('30.50', 0)).toBeNull();
    expect(parseAmount('€12,50')).toBe(1250);
  });

  it('formats them', () => {
    expect(formatMoney(3000, 'JPY')).toBe('JP¥3,000');
    expect(formatMoney(4850, 'EUR')).toBe('€48.50');
    expect(formatMoney(4800, 'USD')).toBe('US$48');
    expect(toInput(3000, 0)).toBe('3000');
    expect(toInput(4850)).toBe('48.50');
  });
});
