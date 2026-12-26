/**
 * Homepage = create a group. One big question, then emoji, colour and people.
 * Ends with the sealing moment and the link to share.
 */
import { CURRENCIES, GROUP_CURRENCIES, localCurrency } from '../core/currency';
import { GROUP_COLOURS, GROUP_EMOJI, MAX_MEMBERS, setGroupColour } from '../config';
import { SCHEMA_VERSION, type Group, type Member } from '../core/model';
import { newId } from '../core/ops';
import { saveGroup, savedGroups } from '../device';
import { GroupSession } from '../sync/session';
import { h, reducedMotion, replace } from '../ui/dom';
import { footer, topbar } from './common';
import FAQ from '../content/split-faq.json';
import ABOUT from '../content/split-about.json';
import { exampleSentences } from '../content/example';
import GUIDES from '../../scripts/guides.json';
import { groupSizeBucket } from '../analytics/events';
import { track, trackOnce } from '../analytics/track';

const SUBMIT_LABEL = 'Seal it and get the link';
/** One line for every screen size; the longer explainer sits under the form. */
const SHORT_LEDE = 'One link for the group chat. No app, no accounts, end-to-end encrypted.';
const ERR = {
  name: 'Name your group first, like "Lisbon weekend".',
  you: 'Add your name so everyone knows who started this.',
  people: 'Add at least one more person. You can add the rest later.',
} as const;

export type Go = (path: string, state?: unknown, opts?: { replace?: boolean }) => void;

export function renderCreate(root: HTMLElement, go: Go) {
  trackOnce('split_create_view');
  let emoji = GROUP_EMOJI[0]!;
  let colour: string = GROUP_COLOURS[0][0];
  const others: string[] = [];
  /** Index of the chip added last, so only that one pops in. -1 = none. */
  let lastAdded = -1;
  setGroupColour(colour);

  // Enter on a phone keyboard says "Next" on the first two fields and moves on, without validating.
  const nameInput = h('input', { class: 'input input--quick', id: 'group-name', type: 'text', placeholder: 'Lisbon weekend, house bills…', maxlength: 60, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next', required: true });
  const youInput = h('input', { class: 'input', id: 'your-name', type: 'text', placeholder: 'Your name', maxlength: 30, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next', required: true });
  const personInput = h('input', { class: 'input', id: 'person-name', type: 'text', placeholder: 'Add a name', maxlength: 30, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'enter' });
  const peopleList = h('div', { class: 'people', 'aria-live': 'polite' });
  // Each field has its own error slot directly under it. Errors only ever come from the Seal button.
  const errSlot = (field: string) => h('p', { id: `err-${field}`, class: 'field-error', role: 'alert' });
  const nameErr = errSlot('group-name');
  const youErr = errSlot('your-name');
  const peopleErr = errSlot('person-name');
  const error = h('p', { class: 'error-text', role: 'alert' });
  const submit = h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, SUBMIT_LABEL);

  const setError = (input: HTMLInputElement, slot: HTMLElement, msg: string) => {
    slot.textContent = msg;
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', slot.id);
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  };
  // Typing in a field clears its own error.
  nameInput.addEventListener('input', () => setError(nameInput, nameErr, ''));
  youInput.addEventListener('input', () => setError(youInput, youErr, ''));
  personInput.addEventListener('input', () => setError(personInput, peopleErr, ''));

  const nextOnEnter = (from: HTMLInputElement, to: HTMLInputElement) =>
    from.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      to.focus();
    });
  nextOnEnter(nameInput, youInput);
  nextOnEnter(youInput, personInput);

  const emojiPicker = h('div', { class: 'picker', role: 'group', 'aria-label': 'Emoji' });
  // The currency balances are worked out in. Costs in other currencies are converted into it.
  const currencySelect = h(
    'select',
    { class: 'input', id: 'group-currency' },
    GROUP_CURRENCIES.map((c) => h('option', { value: c }, `${c}, ${CURRENCIES[c]}`)),
  ) as HTMLSelectElement;
  currencySelect.value = localCurrency();
  const drawEmoji = () =>
    replace(
      emojiPicker,
      GROUP_EMOJI.map((e) =>
        h('button', { type: 'button', class: 'emoji-btn', 'aria-pressed': String(e === emoji), 'aria-label': e, onclick: () => { emoji = e; drawEmoji(); } }, e),
      ),
    );
  drawEmoji();

  const colourPicker = h('div', { class: 'picker', role: 'group', 'aria-label': 'Colour' });
  const drawColours = () =>
    replace(
      colourPicker,
      GROUP_COLOURS.map(([key, label]) =>
        h('button', {
          type: 'button', class: 'swatch', '--c': `var(--${key})`, 'aria-label': label, title: label, 'aria-pressed': String(key === colour),
          onclick: () => { colour = key; setGroupColour(key); drawColours(); },
        }),
      ),
    );
  drawColours();

  const removePerson = (n: string, chip: HTMLElement) => {
    if (chip.classList.contains('is-leaving')) return;
    chip.classList.add('is-leaving');
    // A quick fade and shrink, then redraw. Never waits under reduced motion.
    window.setTimeout(() => {
      const i = others.indexOf(n);
      if (i >= 0) others.splice(i, 1);
      drawPeople();
      personInput.focus();
    }, reducedMotion() ? 0 : 140);
  };

  const drawPeople = () => {
    replace(
      peopleList,
      others.map((n, i) => {
        const chip = h('span', { class: i === lastAdded ? 'person-chip pop-in' : 'person-chip' }, n);
        chip.append(h('button', { type: 'button', 'aria-label': `Remove ${n}`, onclick: () => removePerson(n, chip) }, '✕'));
        return chip;
      }),
    );
    lastAdded = -1;
  };

  const addPerson = () => {
    const n = personInput.value.trim();
    if (!n) return;
    const all = [youInput.value.trim(), ...others].map((x) => x.toLowerCase());
    if (all.includes(n.toLowerCase())) {
      setError(personInput, peopleErr, `${n} is already on the list. Add a surname initial to tell them apart.`);
      return;
    }
    if (others.length + 1 >= MAX_MEMBERS) {
      setError(personInput, peopleErr, `Groups can have up to ${MAX_MEMBERS} people.`);
      return;
    }
    setError(personInput, peopleErr, '');
    others.push(n);
    lastAdded = others.length - 1;
    personInput.value = '';
    drawPeople();
    personInput.focus();
  };
  personInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addPerson();
    }
  });

  const mine = savedGroups().filter((g) => g.key);

  const form = h(
    'form',
    { class: 'stack create', novalidate: true, 'aria-labelledby': mine.length ? 'start-title' : undefined },
    mine.length ? h('h2', { id: 'start-title' }, 'Start another group') : null,
    h('div', { class: 'field' }, h('label', { class: 'field__label field__label--big', for: 'group-name' }, ABOUT.ask), nameInput, nameErr),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'your-name' }, "Who's in? Start with you"), youInput, youErr),
    h(
      'div',
      { class: 'field' },
      h('label', { class: 'sr-only', for: 'person-name' }, 'Add a person'),
      h('div', { class: 'add-person' }, personInput, h('button', { type: 'button', class: 'btn', onclick: addPerson }, 'Add')),
      peopleErr,
      peopleList,
      h('span', { class: 'field__hint' }, 'Names are just labels. Nobody needs an account or an email. You can add more people later.'),
    ),
    h(
      'details',
      { class: 'fold' },
      h('summary', null, h('span', null, 'Make it yours'), h('span', { class: 'small muted' }, 'Emoji, colour and currency')),
      h('div', { class: 'stack', style: { paddingTop: 'var(--s3)' } },
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Pick an emoji'), emojiPicker),
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'And a colour'), colourPicker),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'group-currency' }, 'Currency'),
          currencySelect,
          h('span', { class: 'field__hint' }, 'Balances are shown in this. You can still add costs in any other currency: they’re converted when you add them.'),
        ),
      ),
    ),
    error,
    h(
      'div',
      { class: 'keynote' },
      lockIcon(),
      h('span', null, "Your group is locked with a key that lives only in the link you share. Lose the link and the data can't be recovered, not even by us."),
    ),
    submit,
    h('p', { class: 'field__hint create__next' }, 'Next you’ll get one link to post in your group chat. Nobody else is sent anything.'),
  );

  // Starting setup: the first time someone types into the form on this page load.
  form.addEventListener('input', () => trackOnce('create_start'), { once: true });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    addPerson();
    const name = nameInput.value.trim();
    const you = youInput.value.trim();
    // Check every field at once so each shows its own problem; focus goes to the first.
    setError(nameInput, nameErr, name ? '' : ERR.name);
    setError(youInput, youErr, you ? '' : ERR.you);
    if (others.length === 0 && !peopleErr.textContent) setError(personInput, peopleErr, ERR.people);
    if (!name) return fail(nameInput, 'no-name');
    if (!you) return fail(youInput, 'no-you');
    if (others.length === 0) return fail(personInput, 'no-others');
    error.textContent = '';

    submit.disabled = true;
    submit.textContent = 'Sealing your group…';
    const now = Date.now();
    const me: Member = { id: newId(), name: you, joinedAt: now };
    const group: Group = {
      schema: SCHEMA_VERSION, name, emoji, colour, currency: currencySelect.value, createdAt: now,
      members: [me, ...others.map((n) => ({ id: newId(), name: n }))],
      expenses: [], settlements: [],
      activity: [{ id: newId(), at: now, by: me.id, t: 'created' }],
    };
    try {
      const { session, ownerToken } = await GroupSession.create(group);
      saveGroup({ id: session.id, key: session.key, name, emoji, colour, me: me.id, ownerToken, lastSeenAt: Date.now(), openedAt: Date.now() });
      track(groupSizeBucket(group.members.length));
      // Replace /split in history: Back from the new group goes to wherever you were before,
      // not to an empty form. The key stays in the fragment, exactly as before.
      go(`/g/${session.id}#${session.key}`, { justCreated: true, session }, { replace: true });
    } catch {
      submit.disabled = false;
      submit.textContent = SUBMIT_LABEL;
      error.textContent = "Couldn't reach the server. Check your connection and try again.";
      fail(undefined, 'network');
    }
  });

  function fail(focus: HTMLInputElement | undefined, why: 'no-name' | 'no-you' | 'no-others' | 'network') {
    // create_error is the running total (kept for continuity); create_problem says which reason, from a fixed list.
    track('create_error', `create_problem:${why}`);
    // On a phone the problem may be off screen: bring the field (its error sits right under it) into view.
    (focus ?? error).scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    focus?.focus({ preventScroll: true });
  }

  const recent = mine.length
    ? h(
        'section',
        { class: 'section', 'aria-labelledby': 'mine-title' },
        h('h2', { id: 'mine-title' }, 'Your groups on this device'),
        h(
          'div',
          { class: 'rows' },
          mine.map((g) =>
            h(
              'a',
              { class: 'row', href: `/g/${g.id}#${g.key}`, style: { textDecoration: 'none' } },
              h('span', { class: 'row__icon', style: { background: `var(--${g.colour})` } }, g.emoji || '•'),
              h('span', { class: 'row__main' }, h('span', { class: 'row__title' }, g.name || 'Unnamed group'), h('span', { class: 'row__sub' }, g.ownerToken ? 'You started this' : 'Joined on this device')),
              h('span', { 'aria-hidden': 'true' }, '→'),
            ),
          ),
        ),
        h('p', { class: 'small muted' }, 'Remembered on this device only.'),
      )
    : null;

  const intro = h('div', { class: 'stack create' }, h('h1', null, ABOUT.title), h('p', { class: 'lede lede--short' }, SHORT_LEDE));
  // The longer explainer (and the words search engines read) sits right under the form.
  const more = h('p', { class: 'create__more' }, ABOUT.lede);

  // Plain-English explainer and FAQ: useful for first-time visitors, and what search engines read.
  const about = h(
    'section',
    { class: 'about stack', 'aria-labelledby': 'about-title' },
    h('h2', { id: 'about-title' }, 'How the expense splitter works'),
    h(
      'ol',
      { class: 'about__steps' },
      ABOUT.steps.map(([b, text]) => h('li', null, h('b', null, b), text)),
    ),
    workedExample(),
    h('h2', null, 'Questions'),
    h('div', { class: 'stack' }, FAQ.map((f) => h('details', { class: 'fold' }, h('summary', null, h('span', null, f.q)), h('p', { class: 'muted' }, f.a)))),
    h('h2', null, 'Guides'),
    h('ul', { class: 'about__guides' }, GUIDES.filter((g) => g.tool === 'split').map((g) => h('li', null, h('a', { href: `/guides/${g.slug}` }, g.title)))),
  );

  // Coming back? Your groups come first, then starting another one.
  replace(root, h('main', { class: 'page' }, topbar({ nav: 'split' }), intro, recent, recent ? h('hr', { class: 'rule' }) : null, form, more, about, footer()));
  // On a desktop, start typing straight away. On touch, don't throw a keyboard over the page on arrival.
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (!recent && !coarse) nameInput.focus({ preventScroll: true });
}

/* ---------- Worked example ---------- */

function workedExample() {
  const ex = ABOUT.example;
  const s = exampleSentences(ex);
  return h(
    'div',
    { class: 'about__example stack' },
    h('h2', null, ex.title),
    h('p', null, ex.intro),
    h('ul', { class: 'about__list' }, s.costs.map((t) => h('li', null, t))),
    h('p', null, s.shares),
    h('h3', null, 'To settle up'),
    h('ol', { class: 'about__list' }, s.transfers.map((t) => h('li', null, t))),
    h('p', { class: 'muted' }, ex.outro),
  );
}

/** A small hand-drawn padlock (fixed SVG, no user data). Replaces the emoji: decision 5 keeps emoji for group emoji only. */
function lockIcon(): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = 'keynote__icon';
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="4" y="10.5" width="16" height="11" rx="3" fill="var(--sun)" stroke="currentColor" stroke-width="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="15.5" r="1.6" fill="currentColor"/></svg>';
  return s;
}
