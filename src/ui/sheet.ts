/**
 * Bottom sheet built on <dialog>, so focus trapping comes from the browser.
 *
 * Each open sheet owns a history entry with the page's own href (see history.ts), so the
 * phone's Back button closes the sheet instead of leaving the group. The key in the
 * fragment never moves.
 */
import { h, placeToasts, reducedMotion, rehomeToasts, type Child } from './dom';
import { SheetHistory, type HistoryPort } from './history';

export interface Sheet {
  el: HTMLDialogElement;
  body: HTMLDivElement;
  close: () => void;
  /** Resolves once the opening animation has finished (straight away under reduced motion). */
  opened: Promise<void>;
}

interface Open {
  el: HTMLDialogElement;
  /** Close with the exit animation, without touching history. */
  dismiss: (after?: () => void) => void;
}

const port: HistoryPort = {
  state: () => history.state,
  push: (state) => history.pushState(state, '', location.href),
  replace: (state) => history.replaceState(state, '', location.href),
  back: () => history.back(),
  scrollY: () => Math.round(window.scrollY),
  schedule: (fn) => window.setTimeout(fn, 0),
  cancel: (handle) => window.clearTimeout(handle as number),
};

const sheets = new SheetHistory<Open, HTMLElement>(port, (opener, s) => s.el.contains(opener));

/** Counts sheet openings, so a close can tell whether another sheet took over. */
let openSeq = 0;

/** popstate from main.ts. True when the event only opened or closed sheets. */
export function handlePopstate(state: unknown): boolean {
  const closing = sheets.pop(state);
  if (!closing) return false;
  const seq = openSeq;
  closing.forEach((e, i) => {
    const last = i === closing.length - 1;
    e.sheet.dismiss(last ? () => { if (seq === openSeq) returnFocus(e.rootOpener); } : undefined);
  });
  return true;
}

/** The page is navigating away: true if the current history entry belongs to a sheet. */
export function leavingSheetEntry(): boolean {
  return sheets.leaving();
}

/** route() removed every dialog. */
export function resetSheets() {
  sheets.reset();
  document.querySelectorAll('dialog').forEach((d) => d.remove());
}

const SHEET_EXIT_FALLBACK = 260;

function returnFocus(opener: HTMLElement | null) {
  // Another sheet still open underneath keeps focus inside itself.
  const under = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]:not(.is-closing)')].at(-1);
  if (under) {
    if (opener?.isConnected && under.contains(opener)) opener.focus({ preventScroll: true });
    return;
  }
  if (opener?.isConnected && opener !== document.body) return opener.focus({ preventScroll: true });
  // The page was redrawn while the sheet was open: find the same control again by its key.
  const k = opener?.dataset.k;
  const again = k ? document.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`) : null;
  if (again) return again.focus({ preventScroll: true });
  const heading = document.querySelector<HTMLElement>('main h1');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

export function openSheet(title: string, ...children: Child[]): Sheet {
  // Remember what opened the sheet so focus goes back there when it closes,
  // instead of dropping keyboard and screen reader users at the top of the page.
  const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const body = h('div', { class: 'sheet__body' }, children);
  const closeBtn = h('button', { type: 'button', class: 'btn btn--icon sheet__close', 'aria-label': 'Close' }, '✕');
  const el = h(
    'dialog',
    { class: 'sheet rm-fade', 'aria-label': title },
    h('div', { class: 'sheet__head' }, h('h2', null, title), closeBtn),
    body,
  );

  let gone = false;
  /**
   * The exit animation, then removal and focus return. Focus can only move once the
   * modal dialog has closed: until then the page underneath is inert.
   */
  const dismiss = (after?: () => void) => {
    if (gone) return;
    gone = true;
    rehomeToasts(el);
    const remove = () => {
      if (!el.isConnected) return;
      el.close();
      el.remove();
      after?.();
    };
    if (reducedMotion()) return remove();
    el.classList.add('is-closing');
    const timer = window.setTimeout(remove, SHEET_EXIT_FALLBACK);
    el.addEventListener('animationend', (e) => {
      if (e.target !== el || e.animationName !== 'sheet-down') return;
      window.clearTimeout(timer);
      remove();
    });
  };

  const self: Open = { el, dismiss };
  openSeq++;
  const entry = sheets.open(self, active);

  const close = () => {
    if (gone) return;
    const closed = sheets.close(self) ?? entry;
    const seq = openSeq;
    // If another sheet opens straight after (menu > Invite), it takes focus itself.
    dismiss(() => {
      if (seq === openSeq) returnFocus(closed.rootOpener);
    });
  };

  closeBtn.addEventListener('click', close);
  // Tap on the backdrop closes.
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  // Esc (and Android's back gesture): the same animated close as the X, not the browser's instant one.
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  // If the browser closes it anyway (a cancel it won't let us prevent), tidy up the same way.
  el.addEventListener('close', () => {
    if (gone) return;
    const closed = sheets.close(self) ?? entry;
    gone = true;
    rehomeToasts(el);
    el.remove();
    returnFocus(closed.rootOpener);
  });

  const opened = new Promise<void>((resolve) => {
    if (reducedMotion()) return resolve();
    el.addEventListener('animationend', (e) => {
      if (e.target === el) resolve();
    });
    // No animation ran (styles missing or disabled): start anyway.
    window.setTimeout(resolve, 400);
  });

  document.body.append(el);
  el.showModal();
  placeToasts();
  return { el, body, close, opened };
}
