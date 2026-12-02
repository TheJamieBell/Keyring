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

/**
 * Short-lived message at the bottom of the screen. One at a time: a new one
 * replaces the last. An optional action (e.g. Undo) keeps it up a bit longer.
 */
let toastTimer: number | undefined;
export function toast(message: string, action?: { label: string; run: () => void }) {
  let host = document.getElementById('toasts');
  if (!host) {
    host = h('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' });
    document.body.append(host);
  }
  const t = h('div', { class: 'toast pop-in' }, h('span', null, message));
  if (action) {
    t.append(
      h('button', { type: 'button', class: 'toast__action', onclick: () => { action.run(); t.remove(); } }, action.label),
    );
  }
  host.replaceChildren(t);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), action ? 6000 : 3200);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
