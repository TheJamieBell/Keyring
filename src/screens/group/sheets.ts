/**
 * Sheets that open over the group: settling up, how a balance was worked out,
 * activity, sharing, the sealed moment, wrap-up and the group menu.
 */
import { netBalances, type Transfer } from '../../core/balances';
import { activityLog, activityText, breakdown, timeAgo } from '../../core/insights';

import { parseAmount } from '../../core/money';
import { newId } from '../../core/ops';
import { totalSpent, transfers, wrapUpText } from '../../core/summary';
import { forgetGroup, saveGroup, savedGroup } from '../../device';
import { copyText, h, reducedMotion, replace, toast } from '../../ui/dom';
import { mascot } from '../../ui/mascot';
import { openSheet } from '../../ui/sheet';
import { track } from '../../analytics/track';
import { costSheet } from './costs';
import { logOp, moneyOf, namer, type Ctx } from './ctx';

/* ---------- Settle up ---------- */

/**
 * Record that `t.from` paid `t.to`. Wording depends on whether you're in it.
 * The write happens on submit; the Paid stamp plays after it, never in front of it.
 */
export function settleSheet(ctx: Ctx, t: Transfer) {
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { name } = namer(g, me);
  const youPay = t.from === me;
  const youGet = t.to === me;
  const title = youPay ? `Settle up with ${name(t.to)}` : youGet ? `Settle up with ${name(t.from)}` : `${name(t.from)} paying ${name(t.to)}`;
  const intro = youPay
    ? `Send ${name(t.to)} ${money(t.amount)} your usual way (bank transfer, cash, whatever suits). Then tap the button so everyone sees it's done.`
    : youGet
      ? `Once ${name(t.from)} has sent you ${money(t.amount)}, tap the button so everyone sees it's done.`
      : `Only record this if you know ${name(t.from)} has paid ${name(t.to)}. Usually one of them does it.`;
  const amount = h('input', { class: 'input amount-input', id: 'settle-amount', type: 'text', inputmode: 'decimal', value: (t.amount / 100).toFixed(2), autocomplete: 'off' });
  const error = h('p', { class: 'error-text', role: 'alert' });
  const stamp = h('div', { class: 'stamp-wrap' });
  const btn = h('button', { type: 'submit', class: 'btn btn--primary btn--lg btn--block' }, youPay ? "I've sent it" : youGet ? "I've been paid" : 'Record payment');

  const form = h(
    'form',
    { class: 'stack', novalidate: true },
    h('p', null, intro),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'settle-amount' }, 'Amount paid'), amount, h('span', { class: 'field__hint' }, 'Change this if only part was paid.')),
    error,
    stamp,
    h('p', { class: 'small muted' }, "We never move money. This only updates the group's record."),
    btn,
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    const p = parseAmount(amount.value);
    if (!p) return void (error.textContent = 'Type the amount that was paid.');
    btn.disabled = true;
    // Save first: the stamp is a reward for a write that has already started.
    const settlement = { id: newId(), from: t.from, to: t.to, amount: p, createdAt: Date.now(), createdBy: me };
    ctx.session.update({ t: 'putSettlement', settlement }, logOp(me, { t: 'paid', from: t.from, to: t.to, amount: p }));
    const after = ctx.session.group;
    const left = transfers(after).length;
    track('payment_recorded');
    if (p < t.amount) track('payment_partial');
    if (t.from !== me && t.to !== me) track('payment_by_other');
    if (left === 0) track('all_square');
    replace(stamp, h('span', { class: `stamp${reducedMotion() ? '' : ' is-stamping'}` }, 'Paid'));
    const message = youPay
      ? `Recorded ${money(p)} to ${name(t.to)}.`
      : youGet
        ? `Recorded ${money(p)} from ${name(t.from)}.`
        : `Recorded ${money(p)} from ${name(t.from)} to ${name(t.to)}.`;
    setTimeout(() => {
      sheet.close();
      toast(left === 0 ? `${message} Nobody owes anybody now.` : message, {
        label: 'Undo',
        run: () => {
          ctx.session.update({ t: 'deleteSettlement', id: settlement.id }, logOp(me, { t: 'payment-removed', from: t.from, to: t.to, amount: p }));
          track('payment_removed');
          toast('Payment removed.');
        },
      });
    }, 500);
  });
  const sheet = openSheet(title, form);
}

/** List of payments with the option to remove a mistaken one. */
export function paymentsSheet(ctx: Ctx) {
  track('payments_opened');
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { who, whom } = namer(g, me);
  const list = [...g.settlements].sort((a, b) => b.createdAt - a.createdAt);
  const sheet = openSheet(
    `Payments (${list.length})`,
    list.length
      ? h(
          'div',
          { class: 'rows' },
          list.map((s) =>
            h(
              'div',
              { class: 'row' },
              h('span', { class: 'row__icon', 'aria-hidden': 'true' }, '✓'),
              h('span', { class: 'row__main' }, h('span', { class: 'row__title' }, `${who(s.from)} paid ${whom(s.to)}`), h('span', { class: 'row__sub' }, timeAgo(s.createdAt))),
              h('span', { class: 'row__amt' }, h('span', { class: 'money money--md' }, money(s.amount)), h('button', { type: 'button', class: 'link small', onclick: () => {
                ctx.session.update({ t: 'deleteSettlement', id: s.id }, logOp(me, { t: 'payment-removed', from: s.from, to: s.to, amount: s.amount }));
                track('payment_removed');
                sheet.close();
                toast('Payment removed.', { label: 'Undo', run: () => ctx.session.update({ t: 'putSettlement', settlement: s }, logOp(me, { t: 'paid', from: s.from, to: s.to, amount: s.amount })) });
              } }, 'Remove')),
            ),
          ),
        )
      : h('p', { class: 'muted' }, 'No payments recorded yet.'),
    h('p', { class: 'small muted' }, 'Only remove a payment that was recorded by mistake.'),
  );
}

/* ---------- How we got this ---------- */

export function breakdownSheet(ctx: Ctx) {
  track('breakdown_opened');
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const b = breakdown(g, me);
  const line = (label: string, value: string, strong = false) => h('div', { class: `sum-line${strong ? ' sum-line--total' : ''}` }, h('span', null, label), h('span', { class: 'money money--md' }, value));
  const sheet = openSheet(
    'How we got your balance',
    h(
      'div',
      { class: 'sum' },
      line('You paid for', money(b.paid)),
      line('Your share of all costs', `− ${money(b.share)}`),
      b.sent ? line('You paid people back', `+ ${money(b.sent)}`) : null,
      b.received ? line('People paid you back', `− ${money(b.received)}`) : null,
      line(b.net > 0 ? "You're owed" : b.net < 0 ? 'You owe' : 'All square', money(Math.abs(b.net)), true),
    ),
    b.lines.length
      ? h(
          'div',
          { class: 'section' },
          h('h3', null, 'Cost by cost'),
          h(
            'div',
            { class: 'rows' },
            b.lines.map((l) =>
              h(
                'button',
                { type: 'button', class: 'row', onclick: () => { sheet.close(); costSheet(ctx, l.expense.id); } },
                h('span', { class: 'row__main' }, h('span', { class: 'row__title' }, l.expense.title), h('span', { class: 'row__sub' }, l.paid ? `You paid ${money(l.paid)}` : `Paid by ${namer(g, me).name(l.expense.paidBy)}`)),
                h('span', { class: 'row__amt' }, h('span', { class: 'small muted' }, 'your share'), h('span', { class: 'money money--md' }, money(l.share))),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, "You're not in any costs yet."),
    h('p', { class: 'small muted' }, 'To keep transfers to a minimum, who you pay can change as costs are added. The amount you owe or are owed is always this total.'),
  );
}

/* ---------- Activity ---------- */

export function activityRows(ctx: Ctx, limit?: number) {
  const g = ctx.session.group;
  const log = activityLog(g);
  const items = limit ? log.slice(0, limit) : log;
  return h(
    'ul',
    { class: 'activity' },
    items.map((a) => {
      const isNew = a.at > ctx.since && a.by !== ctx.me;
      return h(
        'li',
        { class: isNew ? 'is-new' : undefined },
        h('span', { class: 'activity__text' }, activityText(g, a, ctx.me)),
        h('span', { class: 'activity__meta' }, isNew ? h('span', { class: 'badge badge--group' }, 'New') : null, timeAgo(a.at)),
      );
    }),
  );
}

export function activitySheet(ctx: Ctx) {
  track('activity_opened');
  openSheet('Activity', activityRows(ctx), h('p', { class: 'small muted' }, 'Every change anyone makes shows here, newest first.'));
}

/* ---------- Share ---------- */

export function groupLink(ctx: Ctx) {
  return `${location.origin}/g/${ctx.session.id}#${ctx.session.key}`;
}

function shareMessage(ctx: Ctx) {
  const g = ctx.session.group;
  return `Add what you paid for ${g.name} here. Tap the link, pick your name, done. No app or sign-up.`;
}

/** A tick for "Copied". Static markup, no user data. */
function tickIcon() {
  const wrap = document.createElement('span');
  wrap.className = 'btn__icon';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return wrap;
}

/**
 * Share (phone share sheet) first, Copy link second, the raw link tucked away.
 * Copy confirms in the button itself, where the eye already is, and only after the
 * clipboard write worked. Nothing is shared or copied without a tap.
 */
export function shareButtons(ctx: Ctx, primary = true, shareLabel = 'Share with the group') {
  const g = ctx.session.group;
  const url = groupLink(ctx);
  const canShare = 'share' in navigator;
  const said = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  let revert: number | undefined;
  const copy = h('button', { type: 'button', class: `btn btn--block${canShare || !primary ? '' : ' btn--primary'}`, onclick: async () => {
    if (await copyText(url)) {
      track('invite_copied');
      window.clearTimeout(revert);
      replace(copy, tickIcon(), 'Copied');
      copy.classList.add('is-done');
      said.textContent = '';
      requestAnimationFrame(() => (said.textContent = 'Link copied. Paste it in the group chat.'));
      revert = window.setTimeout(() => {
        replace(copy, 'Copy link');
        copy.classList.remove('is-done');
      }, 2000);
    } else toast("Couldn't copy here. Open 'Show the link' and copy it.");
  } }, 'Copy link');
  const share = canShare
    ? h('button', { type: 'button', class: `btn btn--block${primary ? ' btn--primary' : ''}`, onclick: () => {
        track('invite_shared');
        // Resolves when the phone says a share went through; cancelling rejects. It can't tell us the message was sent.
        navigator.share({ title: `${g.emoji} ${g.name}`, text: shareMessage(ctx), url }).then(() => {
          track('invite_share_done');
          toast('Shared. People show up here as they tap their name.');
        }, () => {});
      } }, shareLabel)
    : null;
  return [share, copy, said, h('details', { class: 'reveal' }, h('summary', { class: 'link small' }, 'Show the link'), h('div', { class: 'linkbox' }, url))];
}

export function shareSheet(ctx: Ctx) {
  track('invite_opened');
  openSheet(
    'Invite people',
    h('p', null, 'Anyone with the link can open the group, add costs and see balances. No app, no sign-up.'),
    shareButtons(ctx),
    h('p', { class: 'small muted' }, "The link is the key. It never reaches our server. Lose every copy and the group can't be recovered, not even by us."),
  );
}

/** Nudge someone who owes you, with a ready-made message. */
export function remindSheet(ctx: Ctx, t: Transfer) {
  track('remind_opened');
  const g = ctx.session.group;
  const money = moneyOf(g);
  const { name } = namer(g, ctx.me);
  const text = `Hi ${name(t.from)}! For ${g.name} you owe me ${money(t.amount)}. Details are here: ${groupLink(ctx)}`;
  openSheet(
    `Remind ${name(t.from)}`,
    h('div', { class: 'linkbox linkbox--msg' }, text),
    'share' in navigator
      ? h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: () => { track('remind_sent'); navigator.share({ text }).catch(() => {}); } }, 'Send')
      : null,
    h('button', { type: 'button', class: 'btn btn--block', onclick: async () => { track('remind_sent'); toast((await copyText(text)) ? 'Message copied.' : "Couldn't copy here. Select the message instead."); } }, 'Copy message'),
  );
}

/* ---------- Sealed moment ---------- */

export function sealMoment(ctx: Ctx) {
  const calm = reducedMotion();
  const closed = calm ? svgLock(true, 'seal__lock seal__lock--closed rm-fade') : null;
  if (closed) closed.setAttribute('hidden', '');
  const box = h(
    'div',
    { class: `seal${calm ? ' seal--calm' : ''}` },
    h('div', { class: 'seal__stage', 'aria-hidden': 'true' }, svgLock(false, 'seal__lock'), closed, calm ? null : mascot('sealed', 'seal__key')),
    h(
      'div',
      { class: 'seal__msg' },
      h('b', null, 'Sealed.'),
      h('p', null, "Locked with a key that only lives in your link. We can't open it."),
      h('p', null, 'Anyone with the link can join, so post it where your group is.'),
    ),
  );
  const sheet = openSheet(
    'Your group is ready',
    box,
    shareButtons(ctx, true, 'Share the link'),
    h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => sheet.close() }, "I'll share it later"),
  );
  if (calm) {
    // Reduced motion: the words are there at once and the lock simply changes to closed.
    box.classList.add('is-sealed', 'is-said');
    closed!.removeAttribute('hidden');
    return;
  }
  // The key drops once the sheet has arrived; the words follow once the shackle is down.
  void sheet.opened.then(() => {
    box.classList.add('is-sealed');
    setTimeout(() => box.classList.add('is-said'), 450);
  });
}

function svgLock(shut: boolean, className: string) {
  const wrap = document.createElement('span');
  // Static markup, no user data.
  wrap.innerHTML =
    `<svg class="${className}" viewBox="0 0 120 150"><g class="seal__shackle${shut ? ' is-shut' : ''}"><path d="M30 70 V42 a30 30 0 0 1 60 0 V70" fill="none" stroke="var(--line)" stroke-width="12" stroke-linecap="round"/></g><rect x="8" y="64" width="104" height="82" rx="16" fill="var(--group)" stroke="var(--line)" stroke-width="5"/><circle cx="60" cy="98" r="9" fill="var(--on-colour)"/><rect x="56" y="100" width="8" height="22" rx="4" fill="var(--on-colour)"/></svg>`;
  return wrap.firstElementChild!;
}

/* ---------- Wrap-up ---------- */

export function wrapUpSheet(ctx: Ctx) {
  track('wrapup_opened');
  const g = ctx.session.group;
  const money = moneyOf(g);
  const { name } = namer(g, ctx.me);
  const ts = transfers(g);
  const card = h(
    'div',
    { class: 'card card--group wrap' },
    h('span', { class: 'eyebrow' }, `${g.emoji} ${g.name} · ${g.members.length} people · ${money(totalSpent(g))}`),
    h('h3', null, ts.length === 0 ? 'All square! Nobody owes anybody.' : ts.length === 1 ? 'One transfer and we’re done' : `${ts.length} transfers and we’re done`),
    h('ul', { class: 'wrap__list' }, ts.map((t) => h('li', null, h('span', null, `${name(t.from)} → ${name(t.to)}`), h('span', null, money(t.amount))))),
    h('div', { class: 'wrap__footrow' }, h('p', { class: 'wrap__foot' }, 'Split with Keyring · keyring.site/split · free, no sign-up, end-to-end encrypted.'), mascot('wink')),
  );
  openSheet(
    'Wrap-up',
    card,
    h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: async () => {
      track('wrapup_copied');
      if (await copyText(wrapUpText(g))) toast('Summary copied. Paste it in the group chat.');
      else toast("Couldn't copy here. Take a screenshot of the card instead.");
    } }, 'Copy summary for the group chat'),
    h('p', { class: 'small muted center' }, 'Got another trip or house share? ', h('a', { href: '/split' }, 'Start a new group'), '. It takes about a minute.'),
  );
}

/* ---------- Group menu ---------- */

export function menuSheet(ctx: Ctx) {
  const saved = savedGroup(ctx.session.id);
  const g = ctx.session.group;
  const me = ctx.me!;
  const nameInput = h('input', { class: 'input', id: 'add-member', type: 'text', placeholder: 'Their name', maxlength: 30, autocomplete: 'off' });
  const addForm = h(
    'form',
    { class: 'add-person', onsubmit: (e: Event) => {
      e.preventDefault();
      const n = nameInput.value.trim();
      if (!n) return;
      if (ctx.session.group.members.some((m) => m.name.toLowerCase() === n.toLowerCase())) return toast(`${n} is already in the group.`);
      const id = newId();
      ctx.session.update({ t: 'addMember', member: { id, name: n } }, logOp(me, { t: 'person-added', member: id }));
      track('person_added');
      nameInput.value = '';
      toast(`Added ${n}. Costs split with everyone now include them.`);
    } },
    h('label', { class: 'sr-only', for: 'add-member' }, 'Add someone'),
    nameInput,
    h('button', { type: 'submit', class: 'btn' }, 'Add'),
  );

  const sheet = openSheet(
    `${g.emoji} ${g.name}`,
    h('button', { type: 'button', class: 'btn btn--block', onclick: () => { sheet.close(); shareSheet(ctx); } }, 'Invite people'),
    h('button', { type: 'button', class: 'btn btn--block', onclick: () => { sheet.close(); wrapUpSheet(ctx); } }, 'Wrap-up summary'),
    h('button', { type: 'button', class: 'btn btn--block', onclick: () => { sheet.close(); paymentsSheet(ctx); } }, `Payments (${g.settlements.length})`),
    h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Add someone to the group'), addForm),
    h('hr', { class: 'rule' }),
    h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => { sheet.close(); switchSheet(ctx); } }, `Not ${namer(g, me).name(me)}? Switch person`),
    h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => {
      track('forget_group');
      const entry = savedGroup(ctx.session.id);
      forgetGroup(ctx.session.id);
      ctx.session.stop();
      sheet.close();
      ctx.go('/split');
      // After the move, so the message lands on the page you can see.
      toast('Forgotten on this device. The link still opens it.', entry ? {
        label: 'Undo',
        run: () => {
          saveGroup(entry);
          (ctx.go as (path: string, state?: unknown, opts?: { replace?: boolean }) => void)('/split', undefined, { replace: true });
        },
      } : undefined);
    } }, 'Forget this group on this phone'),
    h('p', { class: 'small muted' }, 'Forgetting only clears it from this phone. The group carries on for everyone else, and the link still works.'),
    saved?.ownerToken ? h('hr', { class: 'rule' }) : null,
    saved?.ownerToken
      ? h('button', { type: 'button', class: 'btn btn--ghost btn--block btn--owe', onclick: () => { sheet.close(); endSheet(ctx, saved.ownerToken!); } }, 'End the group for everyone…')
      : null,
  );
}

function switchSheet(ctx: Ctx) {
  const { name } = namer(ctx.session.group, ctx.me);
  const sheet = openSheet(
    'Switch person?',
    h('p', null, `This phone is set to ${name(ctx.me!)}. Switch if someone else is using it, or you picked the wrong name.`),
    h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: () => {
      sheet.close();
      track('switch_person');
      ctx.me = undefined;
      saveGroup({ id: ctx.session.id, me: undefined });
      ctx.redraw();
    } }, 'Pick a different name'),
    h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => sheet.close() }, `Stay as ${name(ctx.me!)}`),
  );
}

function endSheet(ctx: Ctx, ownerToken: string) {
  const btn = h('button', { type: 'button', class: 'btn btn--ink btn--block' }, 'End it for everyone');
  const sheet = openSheet(
    'End this group for everyone?',
    h('p', null, "This deletes the group from our server right now. Nobody can open it again, including you, and there's no undo."),
    h('p', { class: 'small muted' }, 'Want to keep a record? Copy the wrap-up summary first.'),
    btn,
    h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => sheet.close() }, 'Keep it'),
  );
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Ending…';
    try {
      await ctx.session.end(ownerToken);
      sheet.close();
    } catch {
      btn.disabled = false;
      btn.textContent = 'End it for everyone';
      toast("Couldn't reach the server. Try again in a moment.");
    }
  });
}

