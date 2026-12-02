/**
 * Keyring QR: everything that doesn't touch the page.
 * Codes are "static": what you type goes straight into the pattern, so the code
 * works for as long as your link does, and nothing passes through us.
 */
import qrcode from 'qrcode-generator';

// The library's default text encoding drops anything outside Latin-1 (emoji, accents
// beyond Latin-1, other alphabets). Encode as UTF-8 instead, which phones expect.
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

export type Kind = 'link' | 'wifi' | 'text';
export type Security = 'WPA' | 'WEP' | 'nopass';
export type DotStyle = 'square' | 'rounded' | 'dots';
export type Level = 'L' | 'M' | 'Q' | 'H';

/* ---------- What goes in the code ---------- */

/** Turn what someone typed into a link a phone will open. Returns null if it isn't one. */
export function normaliseLink(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && !u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    // URL() adds a trailing slash to a bare domain; keep it as typed.
    return u.pathname === '/' && !u.search && !u.hash && !s.endsWith('/') ? u.href.slice(0, -1) : u.href;
  } catch {
    return null;
  }
}

/** Escape a value for the Wi-Fi QR format: \ ; , : and " get a backslash. */
const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** The standard Wi-Fi join format phones understand: WIFI:T:WPA;S:name;P:password;H:false;; */
export function wifiPayload(ssid: string, password: string, security: Security, hidden = false): string {
  const parts = [`T:${security}`, `S:${wifiEscape(ssid)}`];
  if (security !== 'nopass') parts.push(`P:${wifiEscape(password)}`);
  if (hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}

/* ---------- Making the pattern ---------- */

/** Bytes a code can hold at each error-correction level (byte mode, largest size). */
export const CAPACITY: Record<Level, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 };

export class TooLongError extends Error {}

/** The grid of dark (true) and light (false) squares. */
export function makeMatrix(text: string, level: Level = 'M'): boolean[][] {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > CAPACITY[level]) throw new TooLongError(`${bytes} bytes`);
  const qr = qrcode(0, level);
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

/** True for the three big corner squares phones use to find the code. */
export function isFinder(r: number, c: number, n: number): boolean {
  return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
}

export interface Look {
  fg: string;
  bg: string;
  style: DotStyle;
  /** Blank border in squares. Scanners need at least 2; 4 is the standard. */
  margin: number;
}

export const DEFAULT_LOOK: Look = { fg: '#1b1a17', bg: '#ffffff', style: 'square', margin: 4 };

/** A crisp, scalable SVG of the code. Coordinates are in squares. */
export function toSvg(m: boolean[][], look: Look = DEFAULT_LOOK): string {
  const n = m.length;
  const size = n + look.margin * 2;
  const shapes: string[] = [];
  let square = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!m[r]![c]) continue;
      const x = c + look.margin;
      const y = r + look.margin;
      // Corner squares stay solid so every scanner can lock on.
      if (look.style === 'square' || isFinder(r, c, n)) square += `M${x} ${y}h1v1h-1z`;
      // Shapes fill their whole square so neighbours touch: gaps between them confuse scanners.
      else if (look.style === 'rounded') shapes.push(`<rect x="${x}" y="${y}" width="1" height="1" rx="0.35"/>`);
      else shapes.push(`<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.5"/>`);
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="${look.style === 'square' ? 'crispEdges' : 'geometricPrecision'}">` +
    `<rect width="${size}" height="${size}" fill="${look.bg}"/>` +
    `<g fill="${look.fg}">${square ? `<path d="${square}"/>` : ''}${shapes.join('')}</g></svg>`
  );
}

/* ---------- Will phones read it? ---------- */

function luminance(hex: string): number {
  const v = hex.replace('#', '');
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Contrast ratio between two colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

export type ColourProblem = 'low-contrast' | 'inverted' | null;

/** Phones need dark squares on a light background, with strong contrast. */
export function colourProblem(look: Pick<Look, 'fg' | 'bg'>): ColourProblem {
  if (luminance(look.fg) > luminance(look.bg)) return 'inverted';
  if (contrast(look.fg, look.bg) < 4) return 'low-contrast';
  return null;
}
