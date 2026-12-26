/**
 * The group's main screen, built around you:
 *   1. Your next step (pay someone, get paid, or you're square) and how we got there
 *   2. Who's in the group
 *   3. Your payments; everyone else's balances folded away
 *   4. Costs: the open ones, with the rest one tap away
 *   5. Activity: the latest changes, with what's new since you last looked
 *
 * Redraws keep your place: every control carries a stable data-k (made from
 * local ids only, never logged or sent), so focus, scroll and open folds come
 * back after a background sync. What changed is said in words, where you're looking.
 */
import './group.css';
import { netBalances, type Transfer } from '../../core/balances';
import type { Activity } from '../../core/model';
import { activityLog, activityText } from '../../core/insights';
import { totalSpent, transfers } from '../../core/summary';
import { savedGroup } from '../../device';
import type { GroupSession, SyncState } from '../../sync/session';
import { h, reducedMotion, replace, toast } from '../../ui/dom';
import { mascot } from '../../ui/mascot';
import { trackOnce } from '../../analytics/track';
import { footer, topbar } from '../common';
import { allCostsSheet, costRow, COSTS_ON_HOME, expenseSheet, sortCosts } from './costs';
import { initial, moneyOf, namer, type Ctx } from './ctx';
import { activityRows, activitySheet, breakdownSheet, menuSheet, remindSheet, settleSheet, shareButtons, shareSheet, wrapUpSheet } from './sheets';
import { changesFrom, offlineLine, seeAllLabel, settledLine } from './words';

const ACTIVITY_ON_HOME = 4;
/** How long the "what changed" line stays. */
const CHANGED_MS = 6000;
/** How long a just-saved row keeps its tint (matches the CSS). */
const JUST_SAVED_MS = 1400;

const pairKey = (t: Transfer) => `${t.from}-${t.to}`;

/** The viewer started this group: this phone holds the owner token, or the log says so. */
function startedHere(ctx: Ctx): boolean {
  const g = ctx.session.group;
  if (savedGroup(ctx.session.id)?.ownerToken) return true;
  return g.activity?.find((a) => a.t === 'created')?.by === ctx.me;
}

export function drawHome(ctx: Ctx) {
  const { session } = ctx;
  const v = ctx.view;
  trackOnce('group_view', `view:${session.id}`);
  if (session.state === 'offline') trackOnce('offline_seen', `offline:${session.id}`);
  if (session.state === 'error') trackOnce('save_error', `error:${session.id}`);
  const g = session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { name } = namer(g, me);
  const net = netBalances(g);
  const mine = net.get(me) ?? 0;
  const ts = transfers(g);
  const myPays = ts.filter((t) => t.from === me);
  const myGets = ts.filter((t) => t.to === me);
  const others = ts.filter((t) => t.from !== me && t.to !== me);
  const hasCosts = g.expenses.length > 0;
  const motion = !reducedMotion();

  /* ----- 1. Your next step ----- */
  const shareFirst =
    !v.shareFirstDone && !hasCosts && startedHere(ctx) && !g.members.some((m) => m.id !== me && m.joinedAt);
  if (!shareFirst && startedHere(ctx)) v.shareFirstDone = true;

  let heroText = '';
  const hero = (text: string) => {
    heroText = text;
    return h('span', { class: `money money--hero${text.length > 10 ? ' money--long' : ''}`, 'data-hero': '' }, text);
  };

  let next: (Node | null)[];
  if (shareFirst) {
    const [primary] = shareButtons(ctx, true).filter((x): x is HTMLButtonElement => x instanceof HTMLButtonElement);
    if (primary) {
      primary.dataset.k = 'share';
      if ('share' in navigator && primary.textContent !== 'Copy link') primary.textContent = 'Share the link';
    }
    heroText = 'share';
    next = [
      h('span', { class: 'eyebrow' }, 'Next'),
      h('h2', { class: 'next__title' }, 'Send the link to the group'),
      h('p', null, "Nobody's joined yet. Post the link in your group chat and they'll appear here as they tap their name."),
      primary ? h('div', { class: 'next__action' }, primary) : null,
    ];
  } else if (!hasCosts) {
    heroText = 'first';
    next = [
      h('span', { class: 'eyebrow' }, "Let's get started"),
      h('h2', { class: 'next__title' }, 'Add your first cost'),
      h('p', null, "Everyone adds what they paid for. We'll work out who owes who."),
    ];
  } else if (mine < 0) {
    const one = myPays.length === 1 ? myPays[0]! : null;
    next = [
      h('span', { class: 'eyebrow' }, 'You owe'),
      hero(money(-mine)),
      h('p', null, one ? `Pay ${name(one.to)} and you're sorted.` : `Split between ${myPays.length} people, below.`),
      one
        ? h('button', { type: 'button', class: 'btn btn--ink next__btn', 'data-k': 'next', onclick: () => settleSheet(ctx, one) }, h('span', { class: 'next__btn-k' }, 'Settle up with\u00a0'), h('span', { class: 'next__btn-name' }, name(one.to)))
        : null,
    ];
  } else if (mine > 0) {
    next = [
      h('span', { class: 'eyebrow' }, "You're owed"),
      hero(money(mine)),
      h('p', null, myGets.length === 1 ? `${name(myGets[0]!.from)} owes you. Nothing for you to pay.` : `${myGets.length} people owe you. Nothing for you to pay.`),
    ];
  } else if (ts.length) {
    heroText = 'sorted';
    next = [
      h('span', { class: 'eyebrow' }, 'All square'),
      h('h2', { class: 'next__title' }, "You're sorted"),
      h('p', null, `You don't owe anyone and nobody owes you. ${others.length === 1 ? 'One payment' : `${others.length} payments`} still to go between others.`),
    ];
  } else {
    heroText = 'square';
    const swing = motion && !v.swung;
    v.swung = true;
    next = [
      h(
        'div',
        { class: 'next__square' },
        h(
          'div',
          null,
          h('span', { class: 'eyebrow' }, 'All square'),
          h('h2', { class: 'next__title' }, 'Nobody owes anybody'),
          h('p', null, "Everyone's paid back. Nice work."),
        ),
        mascot('wink', `mascot next__mascot${swing ? ' is-swinging' : ''}`),
      ),
      h('button', { type: 'button', class: 'btn btn--ink', 'data-k': 'next', onclick: () => wrapUpSheet(ctx) }, 'See the wrap-up'),
    ];
  }
  // A new figure rises in; the first draw and non-figures don't move.
  const heroEl = next.find((n): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute('data-hero'));
  if (heroEl && v.hero !== undefined && v.hero !== heroText) heroEl.classList.add('changed', 'rm-fade');
  v.hero = heroText;

  const band = h(
    'section',
    { class: 'band', 'aria-label': 'Your next step' },
    h(
      'div',
      { class: 'band__top' },
      h('h1', { class: 'band__name' }, h('span', { 'aria-hidden': 'true' }, g.emoji), h('span', null, g.name)),
      h('button', { type: 'button', class: 'btn btn--icon menu-btn', 'aria-label': 'Group menu', 'data-k': 'menu', onclick: () => menuSheet(ctx) }, '⋯'),
    ),
    h('div', { class: 'balance' }, next),
    h(
      'div',
      { class: 'band__foot small' },
      h('span', null, 'You are ', h('b', null, name(me))),
      hasCosts ? h('button', { type: 'button', class: 'link', 'data-k': 'breakdown', onclick: () => breakdownSheet(ctx) }, 'How we got this') : null,
    ),
  );

  /* ----- What changed since the last draw (other people's changes) ----- */
  const changedSlot = h('div', { class: 'changes-slot', 'aria-live': 'polite' });
  const freshLine = whatChanged(ctx);

  /* ----- 2. Who's in ----- */
  const people = h(
    'section',
    { class: 'people-strip', 'aria-label': 'People in this group' },
    h(
      'ul',
      { 'aria-label': `${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}` },
      g.members.map((m) =>
        h('li', { class: `person${m.id === me ? ' person--me' : ''}`, title: m.joinedAt ? `${m.name} has joined` : `${m.name} hasn't opened the link yet` },
          h('span', { class: 'person__dot', 'aria-hidden': 'true' }, initial(m.name)),
          h('span', { class: 'person__name' }, m.id === me ? 'You' : m.name),
          m.joinedAt ? h('span', { class: 'sr-only' }, ' (joined)') : h('span', { class: 'person__wait' }, '\u00a0· not joined'),
        ),
      ),
    ),
    h('button', { type: 'button', class: 'btn btn--sm', 'data-k': 'invite', onclick: () => shareSheet(ctx) }, '+ Invite'),
  );

  /* ----- 3. Your payments, then everyone else ----- */
  const payRow = (t: Transfer) => {
    const youPay = t.from === me;
    return h(
      'div',
      { class: 'row pay-row' },
      h('span', { class: `row__icon${youPay ? ' row__icon--owe' : ' row__icon--owed'}`, 'aria-hidden': 'true' }, youPay ? '→' : '←'),
      h(
        'span',
        { class: 'row__main' },
        youPay
          ? h('span', { class: 'row__title pay-line' }, h('span', { class: 'pay-line__fixed' }, 'You pay\u00a0'), h('span', { class: 'row__name' }, name(t.to)))
          : h('span', { class: 'row__title pay-line' }, h('span', { class: 'row__name' }, name(t.from)), h('span', { class: 'pay-line__fixed' }, '\u00a0pays you')),
        h('span', { class: 'money money--md' }, money(t.amount)),
      ),
      youPay
        ? h('button', { type: 'button', class: 'btn btn--primary', 'data-k': `pay:${pairKey(t)}`, onclick: () => settleSheet(ctx, t) }, 'Settle up')
        : h('span', { class: 'row__actions' },
            h('button', { type: 'button', class: 'btn', 'data-k': `pay:${pairKey(t)}`, onclick: () => settleSheet(ctx, t) }, 'Got it'),
            h('button', { type: 'button', class: 'link small', 'data-k': `remind:${pairKey(t)}`, onclick: () => remindSheet(ctx, t) }, 'Remind'),
          ),
    );
  };

  const everyone = ts.length
    ? h(
        'details',
        { class: 'fold', 'data-fold': 'balances' },
        h('summary', { 'data-k': 'balances' }, h('span', null, "Everyone's balances"), h('span', { class: 'small muted' }, `${g.members.length} people`)),
        h(
          'ul',
          { class: 'balances' },
          g.members.map((m) => {
            const n = net.get(m.id) ?? 0;
            return h(
              'li',
              null,
              h('span', null, m.id === me ? `${m.name} (you)` : m.name),
              n > 0
                ? h('span', { class: 'owed-text' }, `is owed ${money(n)}`)
                : n < 0
                  ? h('span', { class: 'owe-text' }, `owes ${money(-n)}`)
                  : h('span', { class: 'muted' }, 'all square'),
            );
          }),
        ),
        others.length
          ? h(
              'div',
              { class: 'section' },
              h('h3', { class: 'small-heading' }, 'Payments between others'),
              h(
                'div',
                { class: 'rows rows--quiet' },
                others.map((t) =>
                  h(
                    'div',
                    { class: 'row pay-row' },
                    h(
                      'span',
                      { class: 'row__main' },
                      h('span', { class: 'row__title pay-line' }, h('span', { class: 'row__name' }, name(t.from)), h('span', { class: 'pay-line__fixed' }, '\u00a0pays\u00a0'), h('span', { class: 'row__name' }, name(t.to))),
                      h('span', { class: 'money money--md' }, money(t.amount)),
                    ),
                    h('button', { type: 'button', class: 'link small', 'data-k': `pay:${pairKey(t)}`, onclick: () => settleSheet(ctx, t) }, 'Record'),
                  ),
                ),
              ),
            )
          : null,
      )
    : null;

  const payments =
    myPays.length || myGets.length || everyone
      ? h(
          'section',
          { class: 'section' },
          myPays.length || myGets.length
            ? (() => {
                // Owed by lots of people? Show the first few and fold the rest.
                const mineAll = [...myPays, ...myGets];
                const first = mineAll.length > 4 ? mineAll.slice(0, 3) : mineAll;
                const rest = mineAll.slice(first.length);
                return [
                  h('h2', null, 'Your payments'),
                  h('div', { class: 'rows' }, first.map(payRow)),
                  rest.length
                    ? h('details', { class: 'fold fold--more', 'data-fold': 'more' }, h('summary', { 'data-k': 'payments' }, h('span', null, `Show ${rest.length} more`), h('span', { class: 'small muted' }, money(rest.reduce((a, t) => a + t.amount, 0)))), h('div', { class: 'rows' }, rest.map(payRow)))
                    : null,
                ];
              })()
            : null,
          everyone,
        )
      : null;

  /* ----- 4. Costs ----- */
  const { open, settled } = sortCosts(ctx);
  const shown = open.slice(0, COSTS_ON_HOME);
  const hidden = g.expenses.length - shown.length;
  const costs = h(
    'section',
    { class: 'section' },
    h('div', { class: 'section__title' }, h('h2', null, 'Costs'), hasCosts ? h('span', { class: 'small muted' }, `${money(totalSpent(g))} in total`) : null),
    !hasCosts
      ? h('div', { class: 'message costs-empty' }, mascot('hello'), h('p', { class: 'muted' }, 'Nobody has to be the accountant.'))
      : shown.length
        ? h('div', { class: 'rows' }, shown.map((e) => costRow(ctx, e)))
        : h('p', { class: 'muted' }, settledLine(settled.length)),
    hidden > 0
      ? h('button', { type: 'button', class: 'btn btn--block', 'data-k': 'allcosts', onclick: () => allCostsSheet(ctx) }, seeAllLabel(g.expenses.length, settled.length))
      : null,
  );

  /* ----- 5. Activity ----- */
  const log = activityLog(g);
  const fresh = log.filter((a) => a.at > ctx.since && a.by !== me).length;
  const activity = log.length
    ? h(
        'section',
        { class: 'section' },
        h('div', { class: 'section__title' }, h('h2', null, 'Activity'), fresh ? h('span', { class: 'badge badge--group' }, `${fresh} new`) : null),
        activityRows(ctx, ACTIVITY_ON_HOME),
        log.length > ACTIVITY_ON_HOME ? h('button', { type: 'button', class: 'btn btn--block', 'data-k': 'activity', onclick: () => activitySheet(ctx) }, 'See all activity') : null,
      )
    : null;

  const addbar = h(
    'div',
    { class: 'addbar' },
    h('div', { class: 'addbar__in' }, h('button', { type: 'button', class: 'btn btn--primary btn--lg btn--block', 'data-k': 'add', onclick: () => expenseSheet(ctx) }, '+ Add a cost')),
  );

  const main = h('main', { class: 'page page--with-bar group-home' }, topbar(), syncline(session), band, changedSlot, people, payments, costs, activity, footer({ startLink: true }));

  // The just-saved row: tinted for a moment, brought into view once.
  const js = v.justSaved;
  let justRow: HTMLElement | null = null;
  if (js && Date.now() < js.until) {
    justRow = main.querySelector<HTMLElement>(`[data-k="${CSS.escape(`cost:${js.id}`)}"]`);
    if (justRow) {
      justRow.classList.add('just-added', 'rm-fade');
      justRow.tabIndex = -1;
    }
  } else v.justSaved = undefined;

  swap(ctx, main, addbar);
  rememberKeys(ctx);

  if (justRow && js?.focus) {
    js.focus = false;
    const r = justRow.getBoundingClientRect();
    const bar = addbar.getBoundingClientRect();
    if (r.top < 0 || r.bottom > Math.min(window.innerHeight, bar.top)) {
      justRow.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
    }
  }

  // Say what changed, after the live region is in the page so it's announced.
  showChanged(ctx, changedSlot, freshLine);
}

/* ---------- Redraw without losing your place ---------- */

function swap(ctx: Ctx, main: HTMLElement, addbar: HTMLElement) {
  const active = document.activeElement;
  const key = active instanceof Element && ctx.root.contains(active) ? (active.closest('[data-k]') as HTMLElement | null)?.dataset.k : undefined;
  const y = window.scrollY;
  const openFolds = new Set([...ctx.root.querySelectorAll<HTMLDetailsElement>('details[data-fold]')].filter((d) => d.open).map((d) => d.dataset.fold));
  replace(ctx.root, main, addbar);
  ctx.root.querySelectorAll<HTMLDetailsElement>('details[data-fold]').forEach((d) => {
    if (openFolds.has(d.dataset.fold)) d.open = true;
  });
  window.scrollTo(0, y);
  if (key) focusKey(ctx, key);
}

/** Focus the control with this data-k, if it's on the screen. */
export function focusKey(ctx: Ctx, key: string): boolean {
  const el = ctx.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`);
  if (!el) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

/**
 * Remember the last control used, so focus can go back to it when a sheet
 * closes, even if the screen was redrawn underneath (the sheet's own opener is gone then).
 */
const watching = new WeakSet<HTMLElement>();
/** The group screen being shown, so the listeners below (added once per root) follow it. */
let current: Ctx | undefined;
function rememberKeys(shown: Ctx) {
  current = shown;
  if (watching.has(shown.root)) return;
  watching.add(shown.root);
  const root = shown.root;
  const note = (e: Event) => {
    const k = (e.target instanceof Element ? (e.target.closest('[data-k]') as HTMLElement | null) : null)?.dataset.k;
    if (k && current) current.view.lastKey = k;
  };
  root.addEventListener('focusin', note);
  root.addEventListener('click', note);
  // 'close' doesn't bubble, but capture sees it. Wait a tick so the sheet's own focus handling runs first.
  document.addEventListener(
    'close',
    (e) => {
      if (!(e.target instanceof HTMLDialogElement)) return;
      setTimeout(() => {
        const ctx = current;
        if (!ctx || !ctx.me || document.querySelector('dialog[open]')) return;
        const a = document.activeElement;
        const lost = !a || a === document.body || !root.contains(a) || a.tagName === 'H1';
        if (lost && ctx.view.lastKey) focusKey(ctx, ctx.view.lastKey);
      }, 0);
    },
    true,
  );
}

/* ---------- What changed ---------- */

/** Other people's changes since the last draw, as one line. Moves the "seen" mark on. */
function whatChanged(ctx: Ctx): string | null {
  const g = ctx.session.group;
  const v = ctx.view;
  const me = ctx.me;
  const log = activityLog(g);
  const newest = log[0]?.at ?? 0;
  if (v.lastSeenActivityAt === undefined) {
    v.lastSeenActivityAt = newest;
    return null;
  }
  const seen = v.lastSeenActivityAt;
  const fresh = log.filter((a) => a.at > seen && a.by !== me);
  v.lastSeenActivityAt = Math.max(seen, newest);
  if (!fresh.length) return null;
  const { name } = namer(g, me);
  if (fresh.length === 1) return changeLine(ctx, fresh[0]!);
  const names = [...new Set(fresh.map((a) => name(a.by)))];
  return changesFrom(fresh.length, names);
}

function changeLine(ctx: Ctx, a: Activity): string {
  const g = ctx.session.group;
  if (a.t === 'joined') return `${namer(g, ctx.me).name(a.member)}'s in.`;
  const s = activityText(g, a, ctx.me);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

let changedTimer: number | undefined;
function showChanged(ctx: Ctx, slot: HTMLElement, line: string | null) {
  const v = ctx.view;
  const now = Date.now();
  if (line) v.changed = { text: line, until: now + CHANGED_MS, fresh: true };
  const c = v.changed;
  if (!c || now >= c.until) {
    v.changed = undefined;
    return;
  }
  // Only a new line animates in; a redraw while it's up just keeps it.
  slot.append(h('p', { class: `changes${c.fresh ? ' is-new rm-fade' : ''}` }, c.text));
  c.fresh = false;
  window.clearTimeout(changedTimer);
  changedTimer = window.setTimeout(() => {
    const el = ctx.root.querySelector<HTMLElement>('.changes');
    v.changed = undefined;
    if (!el) return;
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), reducedMotion() ? 0 : 160);
  }, c.until - now);
}

/* ---------- Saving status ---------- */

/** Changes waiting to save, counted the way a person would (a cost and its log line are one change). */
export function changesWaiting(session: GroupSession): number {
  return session.pending.filter((op) => op.t !== 'log').length;
}

/** Which kind of screen a sync state needs. Saving and saved look the same apart from the pill. */
export function syncCategory(state: SyncState): string {
  return state === 'saved' || state === 'saving' ? 'ok' : state;
}

interface PillState {
  text: string;
  fading: boolean;
  prev: SyncState;
  wasOffline: boolean;
  savingTimer?: number;
  savedTimer?: number;
  fadeTimer?: number;
  unload?: (e: BeforeUnloadEvent) => void;
}
const pills = new WeakMap<GroupSession, PillState>();
function pillState(session: GroupSession): PillState {
  let s = pills.get(session);
  if (!s) {
    s = { text: '', fading: false, prev: session.state, wasOffline: session.state === 'offline' };
    pills.set(session, s);
  }
  return s;
}

/** Always there, always the same height, so going offline or online never moves the screen. */
function syncline(session: GroupSession) {
  const s = pillState(session);
  if (!s.text) s.text = stuckText(session) ?? '';
  return h(
    'div',
    { class: 'syncline' },
    h('span', { class: `syncpill${s.text ? ' is-on' : ''}${s.fading ? ' is-fading' : ''} syncpill--${syncCategory(session.state)}`, role: 'status' }, s.text),
  );
}

function stuckText(session: GroupSession): string | null {
  switch (session.state) {
    case 'offline':
      return offlineLine(changesWaiting(session));
    case 'full':
      return 'Storage full · not saved';
    case 'error':
      return "Couldn't save · retrying";
    default:
      return null;
  }
}

function setPill(session: GroupSession, text: string, fading = false) {
  const s = pillState(session);
  s.text = text;
  s.fading = fading;
  const el = document.querySelector<HTMLElement>('.syncline .syncpill');
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('is-on', !!text);
  el.classList.toggle('is-fading', fading);
  el.className = el.className.replace(/syncpill--\w+/, `syncpill--${syncCategory(session.state)}`);
}

/**
 * Called on every change from the session. Keeps the pill honest, says once
 * when you go offline and when everything's saved again, and asks the browser
 * to warn before leaving while changes are still only on this device.
 */
export function watchSync(session: GroupSession) {
  const s = pillState(session);
  const state = session.state;
  const clear = () => {
    window.clearTimeout(s.savingTimer);
    window.clearTimeout(s.savedTimer);
    window.clearTimeout(s.fadeTimer);
    s.savingTimer = s.savedTimer = s.fadeTimer = undefined;
  };

  if (state === 'saving') {
    if (s.prev !== 'saving') {
      window.clearTimeout(s.savingTimer);
      // Quick saves say nothing until they're done.
      s.savingTimer = window.setTimeout(() => {
        if (session.state === 'saving') setPill(session, 'Saving…');
      }, 400);
    }
  } else if (state === 'saved') {
    if (s.prev !== 'saved') {
      clear();
      if (s.prev === 'saving' || s.wasOffline || s.prev === 'error' || s.prev === 'full') {
        setPill(session, 'Saved');
        s.savedTimer = window.setTimeout(() => {
          setPill(session, 'Saved', true);
          s.fadeTimer = window.setTimeout(() => setPill(session, ''), reducedMotion() ? 0 : 200);
        }, 1500);
      } else setPill(session, '');
    }
    if (s.wasOffline && !session.pending.length) {
      s.wasOffline = false;
      toast("Back online. Everything's saved.");
    }
  } else if (state !== 'gone') {
    clear();
    setPill(session, stuckText(session) ?? '');
    if (state === 'offline' && !s.wasOffline) {
      s.wasOffline = true;
      toast("You're offline. Keep this page open and your changes save when you're back.");
    }
  }
  s.prev = state;

  // Leave warning only while something is waiting to save.
  if (session.pending.length && state !== 'gone' && !s.unload) {
    s.unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', s.unload);
  } else if ((!session.pending.length || state === 'gone') && s.unload) {
    window.removeEventListener('beforeunload', s.unload);
    s.unload = undefined;
  }
}
