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
import { KIND_PAGE, kindFromAddress } from './pages';
import { smoothScrollAfterLoad } from '../home/ready';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Icons (fixed markup from constants, never from what was typed) ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_CHECK = 'M5 12.5l4.5 4.5L19 7.5';
const ICON_WARN = ['M12 3.5L21.5 20h-19z', 'M12 10v4.5', 'M12 17.2v.3'];

function icon(paths: string[], className = 'check-line__icon'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add(className);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}

/** Whether the "Checked: it scans" stamp is already showing for this code (so it only stamps in once). */
let stampShown = false;

/** Put the scan-check result in the status line, and mirror it in words in the phone download bar. */
function setCheck(state: 'none' | 'checking' | 'ok' | 'bad', text = '') {
  const check = $('check');
  // The stamp lands once when a code first checks out, not again on every re-check while typing.
  const fresh = state === 'ok' && !stampShown;
  if (state === 'ok') stampShown = true;
  else if (state !== 'checking') stampShown = false;
  const enter = fresh ? (reducedMotion() ? ' rm-fade' : ' is-new') : '';
  check.className = `check-line${state === 'ok' ? ` is-ok${enter}` : state === 'bad' ? ' is-bad' : ''}`;
  if (state === 'ok') {
    const span = document.createElement('span');
    span.textContent = 'Checked: it scans';
    check.replaceChildren(icon([ICON_CHECK]), span);
  } else if (state === 'bad') {
    const span = document.createElement('span');
    span.textContent = 'Phones may struggle to read this. Try darker squares, a lighter background or the Square style.';
    check.replaceChildren(icon(ICON_WARN), span);
  } else {
    check.textContent = text;
  }
  const bar = $('qr-bar-status');
  bar.className = `qr-bar__status${state === 'ok' ? ' is-ok' : state === 'bad' ? ' is-bad' : ''}`;
  bar.textContent = state === 'ok' ? 'Checked: it scans' : state === 'bad' ? 'May not scan' : state === 'checking' ? 'Checking…' : '';
}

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

/** Shown under the preview while a Wi-Fi code is waiting for its password. Never echoes what was typed. */
const NEED_PASS = 'Add the password to make your code, or choose None if the network is open.';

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
    if (sec !== 'nopass' && !pass) return { text: null, error: NEED_PASS };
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
  if (!current) return;
  const { payload: text, matrix } = current;
  setCheck('checking', 'Checking it scans…');
  // The decoder is fetched on idle after the page starts (so the offline test on /privacy works); this hits that cache.
  const { default: jsQR } = await import('jsqr');
  if (current?.payload !== text) return; // changed while loading
  const canvas = toCanvas(matrix, 480);
  const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const res = jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' });
  const want = new TextEncoder().encode(text);
  const ok = !!res && res.binaryData.length === want.length && res.binaryData.every((b, i) => b === want[i]);
  if (current?.payload === text) lastCheck = { payload: text, ok };
  setCheck(ok ? 'ok' : 'bad');
  if (!ok && lastFailReported !== text) {
    lastFailReported = text;
    track('qr_scan_fail');
  }
}

/* ---------- Render ---------- */

function setExample(on: boolean) {
  $('preview').classList.toggle('is-example', on);
  $('preview-wrap').classList.toggle('is-example', on);
}

/** Downloads only appear once there's a real code; until then a short line says what will happen. */
function setDownloads(on: boolean) {
  document.querySelector<HTMLElement>('.qr__out .downloads')!.hidden = !on;
  $('out-empty').hidden = on;
  updateBar();
  updateNextStep();
}

/** The first real code fills in row by row. Only on that first appearance, never on every keystroke. */
let revealTimer: number | undefined;
function reveal(preview: HTMLElement) {
  if (reducedMotion()) return;
  window.clearTimeout(revealTimer);
  preview.classList.remove('is-revealing');
  void preview.offsetWidth; // restart the animation
  preview.classList.add('is-revealing');
  revealTimer = window.setTimeout(() => {
    preview.classList.remove('is-revealing');
    preview.querySelector('.preview__ghost')?.remove();
  }, 320);
}

/* ---------- Phone download bar ---------- */

const wide = window.matchMedia('(min-width: 900px)');
/** Whether at least half of the preview is on screen. */
let outVisible = true;
/** Whether a field in the form or the look settings has focus (the keyboard is probably up). */
let fieldFocused = false;
let barLeaveTimer: number | undefined;
const FIELD = 'input, select, textarea';
const keyboardUp = () => !!window.visualViewport && window.visualViewport.height < window.innerHeight * 0.75;

/** The phone bar shows only when there's a real code, the preview has scrolled away and nobody is typing. */
function updateBar() {
  const bar = $('qr-bar');
  const show = !!current && !wide.matches && !outVisible && !fieldFocused && !keyboardUp();
  // Room for the bar at the end of the page whenever it could show, so the page doesn't jump as it comes and goes.
  document.body.classList.toggle('has-qr-bar', !!current && !wide.matches);
  if (show) {
    window.clearTimeout(barLeaveTimer);
    bar.classList.remove('is-leaving');
    bar.hidden = false;
    return;
  }
  if (bar.hidden || bar.classList.contains('is-leaving')) return;
  if (reducedMotion()) {
    bar.hidden = true;
    return;
  }
  // Slide out, then hide. The timer is a fallback in case animationend never fires.
  const done = () => {
    window.clearTimeout(barLeaveTimer);
    bar.removeEventListener('animationend', done);
    if (!bar.classList.contains('is-leaving')) return;
    bar.classList.remove('is-leaving');
    bar.hidden = true;
  };
  bar.classList.add('is-leaving');
  bar.addEventListener('animationend', done);
  barLeaveTimer = window.setTimeout(done, 200);
}

if ('IntersectionObserver' in window) {
  new IntersectionObserver(
    ([entry]) => {
      outVisible = !!entry && entry.intersectionRatio >= 0.5;
      updateBar();
    },
    { threshold: [0, 0.25, 0.5, 0.75, 1] },
  ).observe($('preview'));
}
wide.addEventListener('change', updateBar);
window.visualViewport?.addEventListener('resize', updateBar);
document.querySelectorAll<HTMLElement>('.qr__in').forEach((area) => {
  area.addEventListener('focusin', (e) => {
    if (!(e.target as Element).matches?.(FIELD)) return;
    fieldFocused = true;
    updateBar();
  });
  area.addEventListener('focusout', () => {
    // Moving between fields shouldn't flash the bar: look again once focus has settled.
    window.setTimeout(() => {
      const el = document.activeElement;
      fieldFocused = !!el && !!el.closest('.qr__in') && el.matches(FIELD);
      updateBar();
    }, 150);
  });
});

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
  // A Wi-Fi code waiting for its password says so, under the preview (a polite live region).
  const needPass = kind === 'wifi' && error === NEED_PASS ? NEED_PASS : '';
  const needEl = $('wifi-need-pass');
  if (needEl.textContent !== needPass) needEl.textContent = needPass;

  const preview = $('preview');
  const hadCode = current !== null;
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
    // Show an example (in full colour, with an "Example" sticker) so the page never looks empty.
    setExample(true);
    preview.innerHTML = toSvg(makeMatrix('https://keyring.site/qr'), look);
    preview.setAttribute('aria-label', 'Example QR code. Fill in the form to make yours.');
    setCheck('none');
    setDownloads(false);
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
    setExample(true);
    setCheck('none');
    setDownloads(false);
    if (hintEl && e instanceof TooLongError) {
      hintEl.textContent = 'That’s too much for one QR code. Shorten it, or put it on a web page and make a code for the link.';
      hintEl.classList.add('is-error');
      hintEl.previousElementSibling?.setAttribute('aria-invalid', 'true');
    }
    preview.setAttribute('aria-label', 'No QR code yet: the text is too long for one code.');
    buttons.forEach((b) => (b.disabled = true));
    return;
  }

  setExample(false);
  // On the first real code, the example stays underneath at half strength and fades while the new
  // code wipes in, so the box is never blank.
  const example = !hadCode && !reducedMotion() ? preview.querySelector<SVGElement>('svg:not(.preview__ghost)') : null;
  const oldGhost = preview.classList.contains('is-revealing') ? preview.querySelector<SVGElement>('.preview__ghost') : null;
  // Built from our own matrix and colour values only; never from what was typed.
  const svg = toSvg(current.matrix, look);
  preview.innerHTML = svg;
  $('qr-bar-thumb').innerHTML = svg;
  const ghost = example ?? oldGhost;
  if (ghost) {
    ghost.classList.add('preview__ghost');
    ghost.setAttribute('aria-hidden', 'true');
    preview.prepend(ghost);
  }
  setDownloads(true);
  if (!hadCode) reveal(preview);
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

/* ---------- After a download: say so, where it went, and what to do next ---------- */

/** The line under the buttons once something has been downloaded, by kind of code. */
const NEXT_STEP: Record<Kind, string> = {
  wifi: 'Print it where guests can see it. Test it with your phone camera first.',
  link: 'Test it with your phone camera before you print or share it.',
  text: 'Test it with your phone camera before you print or share it.',
};
let downloadedOnce = false;
const doneTimers = new WeakMap<HTMLButtonElement, number>();

function updateNextStep() {
  const el = $('next-step');
  el.hidden = !(downloadedOnce && current);
  el.textContent = NEXT_STEP[kind];
}

/** The pressed button shows a tick and "Downloaded" for two seconds; a live region says the file name. */
function downloaded(btn: HTMLButtonElement, filename: string) {
  if (!btn.dataset.label) btn.dataset.label = btn.textContent ?? '';
  window.clearTimeout(doneTimers.get(btn));
  btn.style.minWidth = `${btn.getBoundingClientRect().width}px`; // no jump as the words change
  const words = document.createElement('span');
  words.textContent = 'Downloaded';
  btn.replaceChildren(icon([ICON_CHECK], 'btn__icon'), words);
  btn.classList.add('is-done');
  doneTimers.set(
    btn,
    window.setTimeout(() => {
      btn.textContent = btn.dataset.label ?? '';
      btn.style.minWidth = '';
      btn.classList.remove('is-done');
    }, 2000),
  );
  // Clear first, so the same message is read again on a second download. Only our own file name, never what was typed.
  const status = $('dl-status');
  status.textContent = '';
  window.setTimeout(() => (status.textContent = `Downloaded ${filename}. Look in your Downloads or Files.`), 50);
  downloadedOnce = true;
  updateNextStep();
}

async function downloadPng(btn: HTMLButtonElement) {
  if (!current) return;
  const name = `qr-${kind}.png`;
  try {
    save(await pngBlob(), name);
  } catch {
    track('qr_export_fail:png');
    return;
  }
  downloaded(btn, name);
  track('qr_download:png', `qr_kind:${kind}` as EventName, checked());
}

$('dl-png').addEventListener('click', () => void downloadPng($<HTMLButtonElement>('dl-png')));
$('qr-bar-dl').addEventListener('click', () => void downloadPng($<HTMLButtonElement>('qr-bar-dl')));
$('dl-svg').addEventListener('click', () => {
  if (!current) return;
  const name = `qr-${kind}.svg`;
  try {
    save(new Blob([toSvg(current.matrix, look)], { type: 'image/svg+xml' }), name);
  } catch {
    track('qr_export_fail:svg');
    return;
  }
  downloaded($<HTMLButtonElement>('dl-svg'), name);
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

/** Show one kind's panel and press its button. */
function showKind(k: Kind) {
  kind = k;
  document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.kind === k)));
  document.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== k));
  const head = KIND_PAGE[k];
  const h1 = document.querySelector<HTMLElement>('.qr__intro h1');
  if (h1) h1.textContent = head.h1;
  document.title = head.title;
  // The Wi-Fi page's breadcrumb only makes sense while it's showing Wi-Fi.
  const crumbs = document.getElementById('qr-crumbs');
  if (crumbs) crumbs.hidden = k !== 'wifi';
  updateNextStep();
}

document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
  b.addEventListener('click', () => {
    const k = b.dataset.kind as Kind;
    if (k !== kind) track(`qr_mode:${k}` as EventName);
    showKind(k);
    // The address follows the tab (fixed paths only, never anything typed), without adding history.
    const path = KIND_PAGE[k].path;
    if (location.pathname + location.search !== path) history.replaceState(null, '', path);
    render();
    document.querySelector<HTMLElement>(`[data-panel="${kind}"] .input`)?.focus();
  }),
);

/* ---------- Wi-Fi form: Enter moves on, like a native form ---------- */

$('wifi-ssid').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  const open = $<HTMLSelectElement>('wifi-sec').value === 'nopass';
  $(open ? 'wifi-sec' : 'wifi-pass').focus();
});
$('wifi-pass').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  // "Done": put the keyboard away so the code is in view.
  $('wifi-pass').blur();
});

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

// The build pre-renders the questions into #qr-faq. Only draw them here if it hasn't.
const FAQ = document.body.dataset.page === 'qr-wifi' ? FAQ_WIFI : FAQ_ALL;
if (!$('qr-faq').querySelector('details')) $('qr-faq').replaceChildren(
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

// Pages like /qr/wifi open on a particular kind of code; /qr?type=text opens on text.
const start = kindFromAddress(location.pathname, location.search) ?? (document.body.dataset.start as Kind | undefined);
if (start && start !== 'link') showKind(start);
render();

// In-page links glide only after load and the first tap or key press, so the first jump to a #fragment is instant.
smoothScrollAfterLoad();

// Fetch the scan checker while the page is idle, so it's ready (and cached) even if you go offline now.
const idle: (cb: () => void) => void = window.requestIdleCallback ?? ((cb) => window.setTimeout(cb, 1500));
idle(() => {
  void import('jsqr');
});
document.body.classList.add('qr-ready');
