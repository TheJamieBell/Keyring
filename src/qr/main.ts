/**
 * Keyring QR page. Everything happens in this browser: the code is drawn here,
 * checked here (by reading it back with a QR decoder) and downloaded from here.
 * The only thing sent anywhere is an anonymous count such as "a PNG was downloaded".
 */
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import '../home/home.css';
import './qr.css';
import { track } from '../analytics/track';
import { trackArrival, trackToolLinks } from '../analytics/source';
import type { EventName } from '../analytics/events';
import FAQ_ALL from './faq.json';
import FAQ_WIFI from './faq-wifi.json';
import {
  colourProblem,
  isFinder,
  makeMatrix,
  normaliseLink,
  toSvg,
  TooLongError,
  wifiPayload,
  CAPACITY,
  type DotStyle,
  type Kind,
  type Look,
  type Security,
} from './core';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/* ---------- State ---------- */

let kind: Kind = 'link';
const look: Look = { fg: '#1b1a17', bg: '#ffffff', style: 'square', margin: 4 };
let current: { payload: string; matrix: boolean[][] } | null = null;
let checkTimer: number | undefined;
let lastFailReported = '';
/** The last scan check: which code it was for and whether it read back correctly. Kept in this page only. */
let lastCheck: { payload: string; ok: boolean } | null = null;
/** Counting a code as "made": once per type per page load, after the person typed and the code settled. */
let userEdited = false;
let madeTimer: number | undefined;
const madeKinds = new Set<Kind>();

const SWATCHES: [string, string, string][] = [
  ['Ink on white', '#1b1a17', '#ffffff'],
  ['Ink on paper', '#1b1a17', '#f6f1e7'],
  ['Ink on yellow', '#1b1a17', '#ffc93c'],
  ['Navy', '#14325c', '#ffffff'],
  ['Forest', '#1d4d32', '#ffffff'],
  ['Berry', '#6b1d4a', '#fff5f8'],
];

track('qr_view');
trackArrival();
trackToolLinks('page');

/* ---------- What goes in the code ---------- */

function payload(): { text: string | null; hint?: string; error?: string } {
  if (kind === 'link') {
    const raw = $<HTMLInputElement>('qr-link').value;
    if (!raw.trim()) return { text: null, hint: 'Paste or type a web address.' };
    const link = normaliseLink(raw);
    if (!link) return { text: null, error: "That doesn't look like a web address. Try something like yoursite.co.uk/page." };
    return { text: link, hint: `Opens ${link}` };
  }
  if (kind === 'wifi') {
    const ssid = $<HTMLInputElement>('wifi-ssid').value;
    const sec = $<HTMLSelectElement>('wifi-sec').value as Security;
    const pass = $<HTMLInputElement>('wifi-pass').value;
    if (!ssid) return { text: null };
    if (sec !== 'nopass' && !pass) return { text: null, error: 'Add the Wi-Fi password, or pick "None" if the network is open.' };
    return { text: wifiPayload(ssid, pass, sec, $<HTMLInputElement>('wifi-hidden').checked) };
  }
  const text = $<HTMLTextAreaElement>('qr-text').value;
  const bytes = new TextEncoder().encode(text).length;
  const hint = text ? `${bytes.toLocaleString('en-GB')} of ${CAPACITY.M.toLocaleString('en-GB')} characters used` : 'Shows as plain text when scanned.';
  return { text: text.trim() ? text : null, hint };
}

/* ---------- Drawing ---------- */

/** Draw the code onto a canvas at about `target` pixels wide. Same shapes as the SVG. */
function toCanvas(m: boolean[][], target: number): HTMLCanvasElement {
  const n = m.length;
  const size = n + look.margin * 2;
  const px = Math.max(1, Math.ceil(target / size));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * px;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = look.fg;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!m[r]![c]) continue;
      const x = (c + look.margin) * px;
      const y = (r + look.margin) * px;
      if (look.style === 'square' || isFinder(r, c, n)) ctx.fillRect(x, y, px, px);
      else if (look.style === 'rounded') {
        ctx.beginPath();
        ctx.roundRect(x, y, px, px, px * 0.35);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x + px / 2, y + px / 2, px * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return canvas;
}

/* ---------- Checking it scans ---------- */

async function checkScan() {
  const check = $('check');
  if (!current) return;
  const { payload: text, matrix } = current;
  check.className = 'check-line';
  check.textContent = 'Checking it scans…';
  // The decoder only loads once someone has made a code.
  const { default: jsQR } = await import('jsqr');
  if (current?.payload !== text) return; // changed while loading
  const canvas = toCanvas(matrix, 480);
  const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const res = jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' });
  const want = new TextEncoder().encode(text);
  const ok = !!res && res.binaryData.length === want.length && res.binaryData.every((b, i) => b === want[i]);
  if (current?.payload === text) lastCheck = { payload: text, ok };
  check.className = `check-line ${ok ? 'is-ok' : 'is-bad'}`;
  check.textContent = ok ? '✓ Scans correctly' : "Phones may struggle to read this. Try darker squares, a lighter background or the Square style.";
  if (!ok && lastFailReported !== text) {
    lastFailReported = text;
    track('qr_scan_fail');
  }
}

/* ---------- Render ---------- */

function render() {
  const { text, hint, error } = payload();
  const hintEl = kind === 'link' ? $('qr-link-hint') : kind === 'text' ? $('qr-text-hint') : null;
  if (hintEl) {
    hintEl.textContent = error ?? hint ?? '';
    hintEl.classList.toggle('is-error', !!error);
    // The hint is the field's description (aria-describedby), so marking the field invalid
    // makes screen readers read the error with it.
    hintEl.previousElementSibling?.toggleAttribute('aria-invalid', !!error);
  }
  const preview = $('preview');
  const buttons = ['dl-png', 'dl-svg', 'copy-img'].map((id) => $<HTMLButtonElement>(id));

  const problem = colourProblem(look);
  const warn = $('colour-warn');
  warn.hidden = !problem;
  warn.textContent =
    problem === 'inverted'
      ? 'Light squares on a dark background: many phone cameras can’t read that. Swap the colours.'
      : problem === 'low-contrast'
        ? 'These colours are quite close. Phones read codes best with dark squares on a light background.'
        : '';

  if (!text) {
    current = null;
    // Show a faded example so the page never looks empty.
    preview.classList.add('is-example');
    preview.innerHTML = toSvg(makeMatrix('https://keyring.site/qr'), look);
    preview.setAttribute('aria-label', 'Example QR code. Fill in the form to make yours.');
    $('check').className = 'check-line';
    $('check').textContent = error ? '' : 'Your code appears here.';
    buttons.forEach((b) => (b.disabled = true));
    if (kind === 'text' && error) {
      hintEl?.classList.add('is-error');
      hintEl?.previousElementSibling?.setAttribute('aria-invalid', 'true');
    }
    return;
  }

  try {
    const matrix = makeMatrix(text, 'M');
    current = { payload: text, matrix };
  } catch (e) {
    current = null;
    preview.classList.add('is-example');
    if (hintEl && e instanceof TooLongError) {
      hintEl.textContent = 'That’s too much for one QR code. Shorten it, or put it on a web page and make a code for the link.';
      hintEl.classList.add('is-error');
      hintEl.previousElementSibling?.setAttribute('aria-invalid', 'true');
    }
    preview.setAttribute('aria-label', 'No QR code yet: the text is too long for one code.');
    buttons.forEach((b) => (b.disabled = true));
    return;
  }

  preview.classList.remove('is-example');
  // Built from our own matrix and colour values only; never from what was typed.
  preview.innerHTML = toSvg(current.matrix, look);
  preview.setAttribute('aria-label', kind === 'wifi' ? 'QR code to join the Wi-Fi network' : `QR code for ${text.slice(0, 80)}`);
  buttons.forEach((b) => (b.disabled = false));
  // A code counts as made when someone typed it and left it for a moment: not on every keystroke or colour change.
  window.clearTimeout(madeTimer);
  if (userEdited && !madeKinds.has(kind)) {
    const k = kind;
    madeTimer = window.setTimeout(() => {
      if (!current || kind !== k || madeKinds.has(k)) return;
      madeKinds.add(k);
      track(`qr_made:${k}` as EventName);
    }, 1500);
  }
  window.clearTimeout(checkTimer);
  checkTimer = window.setTimeout(() => void checkScan(), 250);
}

/* ---------- Downloads ---------- */

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const pngBlob = () =>
  new Promise<Blob>((resolve, reject) => toCanvas(current!.matrix, 1024).toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));

/** Whether the code being exported passed the scan check (counted with each export, never the code itself). */
const checked = (): EventName => `qr_checked:${!current || lastCheck?.payload !== current.payload ? 'pending' : lastCheck.ok ? 'ok' : 'fail'}`;

$('dl-png').addEventListener('click', async () => {
  if (!current) return;
  try {
    save(await pngBlob(), `qr-${kind}.png`);
  } catch {
    track('qr_export_fail:png');
    return;
  }
  track('qr_download:png', `qr_kind:${kind}` as EventName, checked());
});
$('dl-svg').addEventListener('click', () => {
  if (!current) return;
  try {
    save(new Blob([toSvg(current.matrix, look)], { type: 'image/svg+xml' }), `qr-${kind}.svg`);
  } catch {
    track('qr_export_fail:svg');
    return;
  }
  track('qr_download:svg', `qr_kind:${kind}` as EventName, checked());
});
$('copy-img').addEventListener('click', async () => {
  if (!current) return;
  const btn = $<HTMLButtonElement>('copy-img');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob() })]);
    btn.textContent = 'Copied';
    track('qr_copy', checked());
  } catch {
    track('qr_export_fail:copy');
    btn.textContent = 'Can’t copy here. Download instead';
  }
  setTimeout(() => (btn.textContent = 'Copy image'), 2200);
});

/* ---------- Controls ---------- */

document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.kind !== kind) track(`qr_mode:${b.dataset.kind}` as EventName);
    kind = b.dataset.kind as Kind;
    document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== kind));
    render();
    document.querySelector<HTMLElement>(`[data-panel="${kind}"] .input`)?.focus();
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-style]').forEach((b) =>
  b.addEventListener('click', () => {
    look.style = b.dataset.style as DotStyle;
    document.querySelectorAll<HTMLButtonElement>('[data-style]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }),
);

const fg = $<HTMLInputElement>('fg');
const bg = $<HTMLInputElement>('bg');
const swatches = $('swatches');
const drawSwatches = () => {
  swatches.replaceChildren(
    ...SWATCHES.map(([name, f, b]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.title = name;
      btn.setAttribute('aria-label', name);
      btn.setAttribute('aria-pressed', String(look.fg === f && look.bg === b));
      btn.style.setProperty('--f', f);
      btn.style.setProperty('--b', b);
      btn.addEventListener('click', () => {
        look.fg = fg.value = f;
        look.bg = bg.value = b;
        drawSwatches();
        render();
      });
      return btn;
    }),
  );
};
drawSwatches();
fg.addEventListener('input', () => {
  look.fg = fg.value;
  drawSwatches();
  render();
});
bg.addEventListener('input', () => {
  look.bg = bg.value;
  drawSwatches();
  render();
});

$('wifi-show').addEventListener('click', () => {
  const pass = $<HTMLInputElement>('wifi-pass');
  const show = pass.type === 'password';
  pass.type = show ? 'text' : 'password';
  $('wifi-show').textContent = show ? 'Hide' : 'Show';
  $('wifi-show').setAttribute('aria-pressed', String(show));
});

$('qr-form').addEventListener('input', (e) => {
  // Only typing in the content fields counts towards "made", not just opening the page.
  if ((e.target as Element).matches?.('input[type="text"], input[type="url"], input[type="password"], textarea, input:not([type])')) userEdited = true;
  render();
});
$('qr-form').addEventListener('change', render);
$('qr-form').addEventListener('submit', (e) => e.preventDefault());
document.querySelector('.qr__look')!.addEventListener('input', render);

/* ---------- FAQ ---------- */

const FAQ = document.body.dataset.page === 'qr-wifi' ? FAQ_WIFI : FAQ_ALL;
$('qr-faq').replaceChildren(
  ...FAQ.map(({ q, a }) => {
    const d = document.createElement('details');
    const s = document.createElement('summary');
    s.textContent = q;
    const p = document.createElement('p');
    p.textContent = a;
    d.append(s, p);
    return d;
  }),
);

// Pages like /qr/wifi open on a particular kind of code.
const start = document.body.dataset.start as Kind | undefined;
if (start) {
  kind = start;
  document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.kind === kind)));
  document.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== kind));
}
render();
