/**
 * /g/<id>#<key>: open a sealed group.
 *
 * Flow: unlock → pick your name (if this phone doesn't know you yet) → home.
 */
import { setGroupColour } from '../../config';
import type { Id } from '../../core/model';
import { totalSpent } from '../../core/summary';
import { forgetGroup, saveGroup, savedGroup } from '../../device';
import { parseShareLink } from '../../sync/crypto';
import { GroupSession, NotFoundError, WrongKeyError } from '../../sync/session';
import { h, replace, toast } from '../../ui/dom';
import { mascot } from '../../ui/mascot';
import { openSheet } from '../../ui/sheet';
import { footer, messageScreen, topbar } from '../common';
import { logOp, moneyOf, type Ctx } from './ctx';
import { drawHome, syncCategory, watchSync } from './home';
import { sealMoment } from './sheets';
import { newId } from '../../core/ops';
import { openAgeBucket } from '../../analytics/events';
import { track, trackOnce } from '../../analytics/track';

export async function renderGroup(
  root: HTMLElement,
  go: (path: string) => void,
  state?: { justCreated?: boolean; session?: GroupSession },
): Promise<GroupSession | undefined> {
  const link = parseShareLink(location);
  if (!link) {
    track('link_problem:no-key');
    setTitle('This link is missing its key');
    replace(root, messageScreen('oops', 'This link is missing its key', 'Group links have a long key at the end, after a # sign. Ask whoever shared it to send the whole link again.', h('a', { class: 'btn', href: '/split' }, 'Start a new group')));
    return undefined;
  }

  let session = state?.session;
  if (!session) {
    document.title = 'Unlocking your group… · Keyring Split';
    replace(root, h('main', { class: 'page' }, topbar(), h('div', { class: 'message' }, mascot('sealed'), h('p', { class: 'muted' }, 'Unlocking your group…'))));
    try {
      session = await GroupSession.open(link.groupId, link.key);
    } catch (e) {
      if (e instanceof NotFoundError) {
        forgetGroup(link.groupId);
        setTitle('This group has gone');
        replace(root, messageScreen('oops', 'This group has gone', 'It was ended by whoever started it, or nobody touched it for 30 days and it deleted itself. There is no copy anywhere.', h('a', { class: 'btn btn--primary', href: '/split' }, 'Start a new group')));
        // Counted by the server as group_missing.
      } else if (e instanceof WrongKeyError) {
        track('link_problem:wrong-key');
        setTitle("That key doesn't fit");
        replace(root, messageScreen('oops', "That key doesn't fit", "The link might be cut off, or it's an old link. Ask whoever shared it to send the latest one.", h('a', { class: 'btn', href: '/split' }, 'Go to Split')));
      } else {
        track('link_problem:offline');
        setTitle("Can't reach the server");
        replace(root, messageScreen('oops', "Can't reach the server", 'Check your connection and try again. Your group is safe.', h('button', { class: 'btn btn--primary', type: 'button', onclick: () => location.reload() }, 'Try again')));
      }
      return undefined;
    }
  }

  const saved = savedGroup(session.id);
  const g = session.group;
  setGroupColour(g.colour);
  document.title = `${g.emoji} ${g.name} · Keyring Split`;
  saveGroup({ id: session.id, key: session.key, name: g.name, emoji: g.emoji, colour: g.colour, openedAt: Date.now(), lastSeenAt: Date.now() });

  const ctx: Ctx = { session, root, me: saved?.me, since: saved?.lastSeenAt ?? Date.now(), go, redraw: () => draw(ctx), view: {} };
  if (!state?.justCreated) {
    if (saved?.me) track('return_visit');
    track(openAgeBucket(g.createdAt));
  }
  if (ctx.me && !g.members.some((m) => m.id === ctx.me)) ctx.me = undefined;

  session.start();
  session.subscribe(onChange(ctx));
  draw(ctx);
  if (state?.justCreated) sealMoment(ctx);
  return session;
}

/** Fixed words only: never the group's name or key. */
function setTitle(text: string) {
  document.title = `${text} · Keyring Split`;
}

/**
 * Redraw only when something you can see changed: the group itself, or the
 * kind of sync state (fine, offline, full, error, gone). Saving and saved
 * only touch the status pill, so a background save never disturbs you.
 */
function onChange(ctx: Ctx) {
  const { session } = ctx;
  const seen = { json: JSON.stringify(session.group), cat: syncCategory(session.state), pending: '' };
  // Rows show "Not saved yet" only while saving is stuck, so then the pending ids matter too.
  const pendingIds = () =>
    syncCategory(session.state) === 'ok'
      ? ''
      : session.pending.map((op) => (op.t === 'putExpense' ? op.expense.id : op.t === 'patchExpense' ? op.id : '')).join(',');
  return () => {
    watchSync(session);
    const json = JSON.stringify(session.group);
    const cat = syncCategory(session.state);
    const pending = pendingIds();
    if (json === seen.json && cat === seen.cat && pending === seen.pending) return;
    seen.json = json;
    seen.cat = cat;
    seen.pending = pending;
    draw(ctx, true);
  };
}

function draw(ctx: Ctx, fromSync = false) {
  if (ctx.session.state === 'gone') {
    forgetGroup(ctx.session.id);
    if (ctx.session.endedHere) {
      setTitle('Done. The group is deleted');
      replace(ctx.root, messageScreen('sealed', 'Done. The group is deleted.', "It's gone from our server and the link no longer opens anything.", h('a', { class: 'btn btn--primary', href: '/split' }, 'Start a new group')));
    } else {
      setTitle('This group has ended');
      replace(ctx.root, messageScreen('oops', 'This group has ended', "Whoever started it has ended it, and it's been deleted from our server.", h('a', { class: 'btn btn--primary', href: '/split' }, 'Start a new group')));
    }
    return;
  }
  if (!ctx.me) drawJoin(ctx, fromSync);
  else drawHome(ctx);
}

/* ---------- Join: who invited you, then pick your name ---------- */

/**
 * While someone is typing their own name (or has the "not on the list" part
 * open), a sync must not wipe it: only the name tiles are refreshed in place.
 * The full redraw waits until they leave the field empty.
 */
function joinBusy(ctx: Ctx): boolean {
  const input = ctx.root.querySelector<HTMLInputElement>('#new-member');
  const details = input?.closest('details');
  return !!input && (document.activeElement === input || input.value.trim() !== '' || !!details?.open);
}

function drawJoin(ctx: Ctx, fromSync = false) {
  if (fromSync && joinBusy(ctx)) {
    joinHeldBack = true;
    const grid = ctx.root.querySelector<HTMLElement>('.name-grid');
    if (grid) {
      const key = (document.activeElement?.closest('[data-k]') as HTMLElement | null)?.dataset.k;
      replace(grid, nameTiles(ctx));
      if (key) grid.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    }
    return;
  }
  const g = ctx.session.group;
  const money = moneyOf(g);
  const creatorId = g.activity?.find((a) => a.t === 'created')?.by ?? g.members[0]?.id;
  const creator = g.members.find((m) => m.id === creatorId)?.name;
  const spent = totalSpent(g);

  trackOnce('join_view', `join:${ctx.session.id}`);
  const become = (id: Id, isNew = false) => {
    const member = ctx.session.group.members.find((m) => m.id === id);
    if (!member) return;
    track(isNew ? 'join_added_self' : 'join_picked');
    const ops = [];
    if (!member.joinedAt) ops.push({ t: 'claimMember' as const, id, at: Date.now() }, logOp(id, { t: 'joined', member: id }));
    if (ops.length) ctx.session.update(...ops);
    ctx.me = id;
    saveGroup({ id: ctx.session.id, me: id });
    draw(ctx);
    window.scrollTo(0, 0);
    toast(`You're in, ${member.name}.`);
  };

  const pick = (id: Id) => {
    const m = ctx.session.group.members.find((x) => x.id === id);
    if (!m) return;
    if (!m.joinedAt) return become(id);
    // Someone already picked this name on another phone.
    track('join_taken_prompt');
    const sheet = openSheet(
      `Are you ${m.name}?`,
      h('p', null, `${m.name} has already joined on another phone. If that's you on a new phone, carry on. Otherwise pick your own name.`),
      h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: () => { sheet.close(); become(id); } }, `Yes, I'm ${m.name}`),
      h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => sheet.close() }, 'Pick a different name'),
    );
  };

  const newName = h('input', { class: 'input', id: 'new-member', type: 'text', placeholder: 'Your name', maxlength: 30, autocomplete: 'off' });
  const addMe = h(
    'form',
    { class: 'add-person', onsubmit: (e: Event) => {
      e.preventDefault();
      const name = newName.value.trim();
      if (!name) return newName.focus();
      const existing = ctx.session.group.members.find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (existing) return pick(existing.id);
      const id = newId();
      ctx.session.update({ t: 'addMember', member: { id, name } });
      become(id, true);
    } },
    h('label', { class: 'sr-only', for: 'new-member' }, 'Your name'),
    newName,
    h('button', { class: 'btn', type: 'submit', 'data-k': 'joinme' }, 'Add me'),
  );
  // Leaving the field empty (and the section closed) lets a held-back redraw happen.
  const catchUp = () => {
    setTimeout(() => {
      if (!joinHeldBack || ctx.me || joinBusy(ctx) || !ctx.root.contains(newName)) return;
      joinHeldBack = false;
      const key = (document.activeElement?.closest('[data-k]') as HTMLElement | null)?.dataset.k;
      drawJoin(ctx);
      if (key) ctx.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    }, 0);
  };
  newName.addEventListener('blur', catchUp);
  pickName = pick;

  const focusedKey = (document.activeElement?.closest('[data-k]') as HTMLElement | null)?.dataset.k;
  const y = window.scrollY;
  replace(
    ctx.root,
    h(
      'main',
      { class: 'page' },
      topbar(),
      h(
        'section',
        { class: 'band' },
        h('span', { class: 'band__emoji', style: { fontSize: '2.5rem' }, 'aria-hidden': 'true' }, g.emoji),
        h('h1', null, g.name),
        h('p', { style: { fontWeight: 600 } }, creator ? `${creator} invited you to split costs for this group.` : "You've been invited to split costs for this group."),
        h('p', { class: 'small' }, `${g.members.length} people${spent ? ` · ${money(spent)} spent so far` : ''} · no app or sign-up`),
      ),
      h('h2', null, 'Which one are you?'),
      h('div', { class: 'name-grid' }, nameTiles(ctx)),
      h('details', { class: 'stack', ontoggle: catchUp }, h('summary', { class: 'link', 'data-k': 'notlisted' }, "I'm not on the list"), addMe),
      h('p', { class: 'small muted center' }, 'We remember who you are on this phone only.'),
      footer({ startLink: true }),
    ),
  );
  if (fromSync) {
    window.scrollTo(0, y);
    if (focusedKey) ctx.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
  }
}

/** A sync arrived while someone was typing their name; redraw once they're done. */
let joinHeldBack = false;

/** The current join screen's name picker, so tiles redrawn in place still work. */
let pickName: (id: Id) => void = () => {};

function nameTiles(ctx: Ctx) {
  return ctx.session.group.members.map((m) =>
    h('button', { type: 'button', class: 'name-tile', 'data-k': `name:${m.id}`, onclick: () => pickName(m.id) }, m.name, m.joinedAt ? h('small', null, '✓ Joined') : null),
  );
}
