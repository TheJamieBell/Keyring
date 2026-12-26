/**
 * Tiny element builder. Strings always become text nodes, so group data
 * (names, titles) can never be injected as HTML.
 */

export type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> | null;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('--')) el.style.setProperty(k, String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
      else if (k === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = Boolean(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]) {
  for (const c of children.flat(Infinity as 1) as Child[]) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

export function replace(el: Element, ...children: Child[]) {
  el.replaceChildren();
  append(el, children);
}

/** Copy text; returns false if the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* ---------- Toasts ----------
 *
 * Short messages at the bottom of the screen, where the thumb is: above the add bar on a
 * group, inside the open sheet when there is one (the top layer, so never dimmed by the
 * backdrop), never over the header. One live region (role=status) announces them.
 *
 * One toast shows at a time. A plain message never replaces a toast with an action (Undo):
 * it waits until that one leaves. A new action toast replaces the old one.
 */

export interface ToastAction {
  label: string;
  run: () => void;
}

interface LiveToast {
  el: HTMLDivElement;
  action: boolean;
  remaining: number;
  started: number;
  timer: number | undefined;
  hovered: boolean;
}

let live: LiveToast | null = null;
const waiting: { message: string; action?: ToastAction }[] = [];
let host: HTMLDivElement | null = null;

const TOAST_EXIT = 160;
const TOAST_SWAP = 120;

/** How long a toast stays: long enough to read, longer when it offers Undo. */
export function toastDuration(message: string, hasAction: boolean): number {
  return hasAction ? 10000 : Math.max(3200, 1200 + 60 * message.length);
}

function topDialog(except?: Element): HTMLDialogElement | null {
  const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => d !== except && !d.classList.contains('is-closing'));
  return open.at(-1) ?? null;
}

function getHost(except?: Element): HTMLDivElement {
  if (!host) host = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
  const dialog = topDialog(except);
  const parent = dialog ?? document.body;
  if (host.parentElement !== parent) parent.append(host);
  host.classList.toggle('toasts--sheet', !!dialog);
  host.classList.toggle('toasts--bar', !dialog && !!document.querySelector('.addbar'));
  return host;
}

/** A sheet is closing: move any toast out of it, so it isn't removed with the sheet. */
export function rehomeToasts(closing: Element) {
  if (host && closing.contains(host)) getHost(closing);
}

/**
 * A sheet opened. A plain message was about the page behind it, so it fades out rather
 * than sit over the sheet's buttons. An Undo comes up into the sheet, so the backdrop
 * never dims it and it can still be used.
 */
export function placeToasts() {
  if (!live) return;
  if (live.action) getHost();
  else leave(live, true);
}

/** A route change: the old page's messages go with it. */
export function clearToasts() {
  if (live) window.clearTimeout(live.timer);
  live = null;
  waiting.length = 0;
  host?.replaceChildren();
}

function startTimer(t: LiveToast) {
  window.clearTimeout(t.timer);
  if (t.hovered || document.hidden) return;
  t.started = Date.now();
  t.timer = window.setTimeout(() => leave(t), t.remaining);
}

function pauseTimer(t: LiveToast) {
  if (t.timer === undefined) return;
  window.clearTimeout(t.timer);
  t.timer = undefined;
  t.remaining = Math.max(800, t.remaining - (Date.now() - t.started));
}

function leave(t: LiveToast, quick = false, drain = true) {
  window.clearTimeout(t.timer);
  t.timer = undefined;
  if (live === t) live = null;
  const el = t.el;
  if (reducedMotion()) el.remove();
  else {
    el.classList.add(quick ? 'is-swapping' : 'is-leaving');
    window.setTimeout(() => el.remove(), (quick ? TOAST_SWAP : TOAST_EXIT) + 40);
  }
  if (drain) drainWaiting();
}

/** A message that was waiting behind an Undo gets its turn. */
function drainWaiting() {
  if (live) return;
  const next = waiting.shift();
  if (next) show(next.message, next.action);
}

function show(message: string, action?: ToastAction) {
  const container = getHost();
  const el = h('div', { class: 'toast rm-fade' }, h('span', { class: 'toast__msg' }, message));
  const t: LiveToast = { el, action: !!action, remaining: toastDuration(message, !!action), started: Date.now(), timer: undefined, hovered: false };
  if (action) {
    el.append(
      h('button', { type: 'button', class: 'toast__action', onclick: () => {
        leave(t, false, false);
        action.run();
        // The action's own confirmation ("Payment removed.") goes first; older news waits.
        drainWaiting();
      } }, action.label),
    );
  }
  el.addEventListener('pointerenter', () => { t.hovered = true; pauseTimer(t); });
  el.addEventListener('pointerleave', () => { t.hovered = false; startTimer(t); });
  el.addEventListener('focusin', () => { t.hovered = true; pauseTimer(t); });
  el.addEventListener('focusout', () => { t.hovered = false; startTimer(t); });
  el.addEventListener('animationend', (e) => {
    // Done entering: drop the class so a move between hosts doesn't replay it.
    if (e.target === el && e.animationName === 'toast-in') el.classList.remove('rm-fade');
  });
  live = t;
  container.append(el);
  startTimer(t);
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (!live) return;
  if (document.hidden) pauseTimer(live);
  else startTimer(live);
});

export function toast(message: string, action?: ToastAction) {
  if (live?.action && !action) {
    // Never knock an Undo off the screen: wait for it to go.
    waiting.push({ message });
    return;
  }
  if (live) leave(live, true, false);
  show(message, action);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
