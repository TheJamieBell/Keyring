/** Bottom sheet built on <dialog>, so focus trapping and Esc come from the browser. */
import { h, type Child } from './dom';

export interface Sheet {
  el: HTMLDialogElement;
  body: HTMLDivElement;
  close: () => void;
}

export function openSheet(title: string, ...children: Child[]): Sheet {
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
  el.addEventListener('close', () => el.remove());
  document.body.append(el);
  el.showModal();
  return { el, body, close };
}
