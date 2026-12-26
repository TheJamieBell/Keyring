/**
 * The group's main screen, built around you:
 *   1. Your next step (pay someone, get paid, or you're square) and how we got there
 *   2. Who's in the group
 *   3. Your payments; everyone else's balances folded away
 *   4. Costs: the open ones, with the rest one tap away
 *   5. Activity: the latest changes, with what's new since you last looked
 */
import { netBalances, type Transfer } from '../../core/balances';
import { activityLog } from '../../core/insights';
import { totalSpent, transfers } from '../../core/summary';
import { h, replace } from '../../ui/dom';
import { mascot } from '../../ui/mascot';
import { trackOnce } from '../../analytics/track';
import { footer, topbar } from '../common';
import { allCostsSheet, costRow, COSTS_ON_HOME, expenseSheet, sortCosts } from './costs';
import { initial, moneyOf, namer, type Ctx } from './ctx';
import { activityRows, activitySheet, breakdownSheet, menuSheet, remindSheet, settleSheet, shareSheet, wrapUpSheet } from './sheets';

const ACTIVITY_ON_HOME = 4;

export function drawHome(ctx: Ctx) {
  const { session } = ctx;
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

  /* ----- 1. Your next step ----- */
  let next: (Node | null)[];
  if (!hasCosts) {
    next = [
      h('span', { class: 'eyebrow' }, "Let's get started"),
      h('h2', { class: 'next__title' }, 'Add your first cost'),
      h('p', null, "Everyone adds what they paid for. We'll work out who owes who."),
    ];
  } else if (mine < 0) {
    const one = myPays.length === 1 ? myPays[0]! : null;
    next = [
      h('span', { class: 'eyebrow' }, 'You owe'),
      h('span', { class: 'money money--hero' }, money(-mine)),
      h('p', null, one ? `Pay ${name(one.to)} and you're sorted.` : `Split between ${myPays.length} people, below.`),
      one ? h('button', { type: 'button', class: 'btn btn--ink', onclick: () => settleSheet(ctx, one) }, `Pay ${name(one.to)}`) : null,
    ];
  } else if (mine > 0) {
    next = [
      h('span', { class: 'eyebrow' }, "You're owed"),
      h('span', { class: 'money money--hero' }, money(mine)),
      h('p', null, myGets.length === 1 ? `${name(myGets[0]!.from)} owes you. Nothing for you to pay.` : `${myGets.length} people owe you. Nothing for you to pay.`),
    ];
  } else if (ts.length) {
    next = [
      h('span', { class: 'eyebrow' }, 'All square'),
      h('h2', { class: 'next__title' }, "You're sorted"),
      h('p', null, `You don't owe anyone and nobody owes you. ${others.length === 1 ? 'One payment' : `${others.length} payments`} still to go between others.`),
    ];
  } else {
    next = [
      h('span', { class: 'eyebrow' }, 'All square'),
      h('h2', { class: 'next__title' }, 'Nobody owes anybody'),
      h('p', null, 'Everyone is paid back.'),
      h('button', { type: 'button', class: 'btn btn--ink', onclick: () => wrapUpSheet(ctx) }, 'See the wrap-up'),
    ];
  }

  const band = h(
    'section',
    { class: 'band', 'aria-label': 'Your next step' },
    h(
      'div',
      { class: 'band__top' },
      h('h1', { class: 'band__name' }, h('span', { 'aria-hidden': 'true' }, g.emoji), h('span', null, g.name)),
      h('button', { type: 'button', class: 'btn btn--icon', 'aria-label': 'Group menu', onclick: () => menuSheet(ctx) }, '⋯'),
    ),
    h('div', { class: 'balance' }, next),
    h(
      'div',
      { class: 'band__foot small' },
      h('span', null, 'You are ', h('b', null, name(me))),
      hasCosts ? h('button', { type: 'button', class: 'link', onclick: () => breakdownSheet(ctx) }, 'How we got this') : null,
    ),
  );

  /* ----- 2. Who's in ----- */
  const people = h(
    'section',
    { class: 'people-strip', 'aria-label': 'People in this group' },
    // Scrolls sideways when the group is big, so it takes focus: keyboard users can scroll it with the arrow keys.
    h(
      'ul',
      { tabindex: 0, 'aria-label': `${g.members.length} ${g.members.length === 1 ? 'person' : 'people'}` },
      g.members.map((m) =>
        h('li', { class: `person${m.id === me ? ' person--me' : ''}`, title: m.joinedAt ? `${m.name} has joined` : `${m.name} hasn't opened the link yet` },
          h('span', { class: 'person__dot', 'aria-hidden': 'true' }, initial(m.name)),
          h('span', null, m.id === me ? 'You' : m.name),
          m.joinedAt ? h('span', { class: 'sr-only' }, ' (joined)') : h('span', { class: 'person__wait' }, ' · not joined'),
        ),
      ),
    ),
    h('button', { type: 'button', class: 'btn btn--sm', onclick: () => shareSheet(ctx) }, '+ Invite'),
  );

  /* ----- 3. Your payments, then everyone else ----- */
  const payRow = (t: Transfer) => {
    const youPay = t.from === me;
    return h(
      'div',
      { class: 'row' },
      h('span', { class: `row__icon${youPay ? ' row__icon--owe' : ' row__icon--owed'}`, 'aria-hidden': 'true' }, youPay ? '→' : '←'),
      h(
        'span',
        { class: 'row__main' },
        h('span', { class: 'row__title' }, youPay ? `You pay ${name(t.to)}` : `${name(t.from)} pays you`),
        h('span', { class: 'money money--md' }, money(t.amount)),
      ),
      youPay
        ? h('button', { type: 'button', class: 'btn btn--primary', onclick: () => settleSheet(ctx, t) }, "I've paid")
        : h('span', { class: 'row__actions' },
            h('button', { type: 'button', class: 'btn', onclick: () => settleSheet(ctx, t) }, 'Got it'),
            h('button', { type: 'button', class: 'link small', onclick: () => remindSheet(ctx, t) }, 'Remind'),
          ),
    );
  };

  const everyone = ts.length
    ? h(
        'details',
        { class: 'fold' },
        h('summary', null, h('span', null, "Everyone's balances"), h('span', { class: 'small muted' }, `${g.members.length} people`)),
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
                    { class: 'row' },
                    h('span', { class: 'row__main' }, h('span', { class: 'row__title' }, `${name(t.from)} pays ${name(t.to)}`), h('span', { class: 'money money--md' }, money(t.amount))),
                    h('button', { type: 'button', class: 'link small', onclick: () => settleSheet(ctx, t) }, 'Record'),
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
                    ? h('details', { class: 'fold fold--more' }, h('summary', null, h('span', null, `Show ${rest.length} more`), h('span', { class: 'small muted' }, money(rest.reduce((a, t) => a + t.amount, 0)))), h('div', { class: 'rows' }, rest.map(payRow)))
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
      ? h('div', { class: 'message', style: { paddingBlock: 'var(--s4)' } }, mascot('hello'), h('p', { class: 'muted' }, 'No costs yet. Everyone adds their own, so nobody has to be the accountant.'))
      : shown.length
        ? h('div', { class: 'rows' }, shown.map((e) => costRow(ctx, e)))
        : h('p', { class: 'muted' }, `All ${settled.length} ${settled.length === 1 ? 'cost is' : 'costs are'} settled.`),
    hidden > 0
      ? h('button', { type: 'button', class: 'btn btn--block', onclick: () => allCostsSheet(ctx) }, `See all ${g.expenses.length} costs${settled.length ? ` (${settled.length} settled)` : ''}`)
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
        log.length > ACTIVITY_ON_HOME ? h('button', { type: 'button', class: 'btn btn--block', onclick: () => activitySheet(ctx) }, 'See all activity') : null,
      )
    : null;

  const status = statusLine(session.state, session.pending.length);
  const addbar = h('div', { class: 'addbar' }, h('div', { class: 'addbar__in' }, h('button', { type: 'button', class: 'btn btn--primary btn--lg btn--block', onclick: () => expenseSheet(ctx) }, '+ Add a cost')));

  const y = window.scrollY;
  const openFolds = [...ctx.root.querySelectorAll('details.fold')].map((d) => (d as HTMLDetailsElement).open);
  replace(ctx.root, h('main', { class: 'page page--with-bar' }, topbar(), status, band, people, payments, costs, activity, footer({ startLink: true })), addbar);
  ctx.root.querySelectorAll('details.fold').forEach((d, i) => { if (openFolds[i]) d.setAttribute('open', ''); });
  window.scrollTo(0, y);
}

function statusLine(state: Ctx['session']['state'], pending: number): HTMLElement | null {
  const text: Partial<Record<Ctx['session']['state'], string>> = {
    offline: pending ? "You're offline. Your changes will save when you're back online. Keep this page open." : "You're offline. Showing the last version we saw.",
    full: 'This group is too big to save. Remove some old costs and try again.',
    error: "Something went wrong saving. We'll keep trying.",
  };
  const t = text[state];
  return t ? h('div', { class: 'status-bar', role: 'status' }, t) : null;
}
