/** Bottom sheet built on <dialog>, so focus trapping and Esc come from the browser. */
import { h, type Child } from './dom';

export interface Sheet {
  el: HTMLDialogElement;
  body: HTMLDivElement;
  close: () => void;
}

export function openSheet(title: string, ...children: Child[]): Sheet {
  // Remember what opened the sheet so focus goes back there when it closes,
  // instead of dropping keyboard and screen reader users at the top of the page.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const body = h('div', { class: 'sheet__body' }, children);
  const closeBtn = h('button', { type: 'button', class: 'btn btn--icon sheet__close', 'aria-label': 'Close' }, '✕');
  const el = h(
    'dialog',
    { class: 'sheet', 'aria-label': title },
    h('div', { class: 'sheet__head' }, h('h2', null, title), closeBtn),
    body,
  );
  const close = () => {
    el.classList.add('is-closing');
    setTimeout(() => {
      el.close();
      el.remove();
    }, 160);
  };
  closeBtn.addEventListener('click', close);
  // Tap on the backdrop closes.
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.addEventListener('close', () => {
    el.remove();
    // The opener may itself have been redrawn while the sheet was open (a re-render
    // replaces the page): only hand focus back if it is still in the document.
    if (document.querySelector('dialog[open]')) return;
    if (opener?.isConnected && opener !== document.body) return opener.focus({ preventScroll: true });
    // Opened by the page itself (or the opener is gone): start from the page's heading.
    const heading = document.querySelector<HTMLElement>('main h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  });
  document.body.append(el);
  el.showModal();
  return { el, body, close };
}
