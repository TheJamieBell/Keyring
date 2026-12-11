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
import { drawHome } from './home';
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
    replace(root, messageScreen('oops', 'This link is missing its key', 'Group links have a long key at the end, after a # sign. Ask whoever shared it to send the whole link again.', h('a', { class: 'btn', href: '/split' }, 'Start a new group')));
    return undefined;
  }

  let session = state?.session;
  if (!session) {
    replace(root, h('main', { class: 'page' }, topbar(), h('div', { class: 'message' }, mascot('sealed'), h('p', { class: 'muted' }, 'Unlocking your group…'))));
    try {
      session = await GroupSession.open(link.groupId, link.key);
    } catch (e) {
      if (e instanceof NotFoundError) {
        forgetGroup(link.groupId);
        replace(root, messageScreen('oops', 'This group has gone', 'It was ended by whoever started it, or nobody touched it for 30 days and it deleted itself. There is no copy anywhere.', h('a', { class: 'btn btn--primary', href: '/split' }, 'Start a new group')));
        // Counted by the server as group_missing.
      } else if (e instanceof WrongKeyError) {
        track('link_problem:wrong-key');
        replace(root, messageScreen('oops', "That key doesn't fit", "The link might be cut off, or it's an old link. Ask whoever shared it to send the latest one.", h('a', { class: 'btn', href: '/split' }, 'Go to Split')));
      } else {
        track('link_problem:offline');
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

  const ctx: Ctx = { session, root, me: saved?.me, since: saved?.lastSeenAt ?? Date.now(), go, redraw: () => draw(ctx) };
  if (!state?.justCreated) {
    if (saved?.me) track('return_visit');
    track(openAgeBucket(g.createdAt));
  }
  if (ctx.me && !g.members.some((m) => m.id === ctx.me)) ctx.me = undefined;

  session.start();
  session.subscribe(() => draw(ctx));
  draw(ctx);
  if (state?.justCreated) sealMoment(ctx);
  return session;
}

function draw(ctx: Ctx) {
  if (ctx.session.state === 'gone') {
    forgetGroup(ctx.session.id);
    replace(ctx.root, messageScreen('oops', 'This group has ended', 'It has been deleted from our server. Nobody can open it again.', h('a', { class: 'btn btn--primary', href: '/split' }, 'Start a new group')));
    return;
  }
  if (!ctx.me) drawJoin(ctx);
  else drawHome(ctx);
}

/* ---------- Join: who invited you, then pick your name ---------- */

function drawJoin(ctx: Ctx) {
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
    toast(isNew || !g.expenses.length ? `Welcome, ${member.name}. Add anything you paid for and we'll work out who owes who.` : `Welcome, ${member.name}. Here's where you stand.`);
  };

  const pick = (id: Id) => {
    const m = g.members.find((x) => x.id === id)!;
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
      const existing = g.members.find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (existing) return pick(existing.id);
      const id = newId();
      ctx.session.update({ t: 'addMember', member: { id, name } });
      become(id, true);
    } },
    h('label', { class: 'sr-only', for: 'new-member' }, 'Your name'),
    newName,
    h('button', { class: 'btn', type: 'submit' }, 'Add me'),
  );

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
      h(
        'div',
        { class: 'name-grid' },
        g.members.map((m) =>
          h('button', { type: 'button', class: 'name-tile', onclick: () => pick(m.id) }, m.name, m.joinedAt ? h('small', null, '✓ Joined') : null),
        ),
      ),
      h('details', { class: 'stack' }, h('summary', { class: 'link' }, "I'm not on the list"), addMe),
      h('p', { class: 'small muted center' }, 'We remember who you are on this phone only.'),
      footer({ startLink: true }),
    ),
  );
}
