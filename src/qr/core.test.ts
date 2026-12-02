import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { colourProblem, makeMatrix, normaliseLink, toSvg, TooLongError, wifiPayload } from './core';

/** Render a matrix to RGBA pixels and read it back with a real QR decoder. */
function decode(m: boolean[][], scale = 6, margin = 4): Uint8Array | null {
  const n = m.length;
  const size = (n + margin * 2) * scale;
  const px = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (m[r]![c])
        for (let y = 0; y < scale; y++)
          for (let x = 0; x < scale; x++) {
            const i = (((r + margin) * scale + y) * size + (c + margin) * scale + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = 0;
          }
  const res = jsQR(px, size, size);
  return res ? new Uint8Array(res.binaryData) : null;
}
const bytes = (s: string) => new TextEncoder().encode(s);

describe('links', () => {
  it('adds https:// when it is missing', () => {
    expect(normaliseLink('keyring.site')).toBe('https://keyring.site');
    expect(normaliseLink('  https://keyring.site/split ')).toBe('https://keyring.site/split');
    expect(normaliseLink('www.example.com/menu?table=4')).toBe('https://www.example.com/menu?table=4');
  });
  it('rejects things that are not links', () => {
    expect(normaliseLink('')).toBeNull();
    expect(normaliseLink('hello')).toBeNull();
    expect(normaliseLink('not a link')).toBeNull();
  });
});

describe('wifi', () => {
  it('uses the standard format and escapes special characters', () => {
    expect(wifiPayload('Home', 'pass', 'WPA')).toBe('WIFI:T:WPA;S:Home;P:pass;;');
    expect(wifiPayload('Café;1', 'p:a"ss\\', 'WPA', true)).toBe('WIFI:T:WPA;S:Café\\;1;P:p\\:a\\"ss\\\\;H:true;;');
    expect(wifiPayload('Open', 'ignored', 'nopass')).toBe('WIFI:T:nopass;S:Open;;');
  });
});

describe('codes read back exactly', () => {
  it.each([
    'https://keyring.site/split',
    'WIFI:T:WPA;S:Home;P:pa ss;;',
    'Table 4 🎄 Café — naïve ñ 日本',
    'x'.repeat(1200),
  ])('%s', (text) => {
    expect(decode(makeMatrix(text, 'M'))).toEqual(bytes(text));
  });

  it('refuses text that cannot fit', () => {
    expect(() => makeMatrix('x'.repeat(3000), 'M')).toThrow(TooLongError);
  });
});

describe('svg', () => {
  it('renders every style with the chosen colours', () => {
    const m = makeMatrix('https://keyring.site');
    for (const style of ['square', 'rounded', 'dots'] as const) {
      const svg = toSvg(m, { fg: '#123456', bg: '#fefefe', style, margin: 4 });
      expect(svg).toMatch(/^<svg/);
      expect(svg).toContain('fill="#123456"');
      expect(svg).toContain('fill="#fefefe"');
    }
  });
});

describe('colour checks', () => {
  it('flags light-on-dark and weak contrast', () => {
    expect(colourProblem({ fg: '#000000', bg: '#ffffff' })).toBeNull();
    expect(colourProblem({ fg: '#ffffff', bg: '#000000' })).toBe('inverted');
    expect(colourProblem({ fg: '#ffc93c', bg: '#ffffff' })).toBe('low-contrast');
    expect(colourProblem({ fg: '#1b1a17', bg: '#ffc93c' })).toBeNull();
  });
});
