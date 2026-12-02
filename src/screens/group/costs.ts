/**
 * Costs: the short list on the main screen, the full list, a cost's own page
 * (who shares it and where each person stands), and the add/edit form.
 */
import { netBalances, participants } from '../../core/balances';
import { costView, coverage, type PersonStatus } from '../../core/insights';
import type { Expense, Id } from '../../core/model';
import { parseAmount } from '../../core/money';
import { newId } from '../../core/ops';
import { parseQuickAdd } from '../../core/quickadd';
import { totalSpent } from '../../core/summary';
import { h, replace, toast } from '../../ui/dom';
import { openSheet } from '../../ui/sheet';
import { track } from '../../analytics/track';
import { initial, logOp, moneyOf, namer, type Ctx } from './ctx';

/** How many open costs the main screen shows before "See all costs". */
export const COSTS_ON_HOME = 4;

/* ---------- One row ---------- */

export function costRow(ctx: Ctx, e: Expense, settled = false) {
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { who } = namer(g, me);
  const ids = g.members.map((m) => m.id);
  const sharers = e.split.kind === 'equal' ? participants(e.split, ids) : ids;
  const count = sharers.length;
  const people = count === ids.length ? 'everyone' : `${count} ${count === 1 ? 'person' : 'people'}`;
  const single = netBalances({ members: g.members, expenses: [e], settlements: [] }).get(me) ?? 0;
  const badge = settled
    ? h('span', { class: 'badge' }, 'Settled')
    : single > 0
      ? h('span', { class: 'badge badge--owed' }, `You're owed ${money(single)}`)
      : single < 0
        ? h('span', { class: 'badge badge--owe' }, `Your share ${money(-single)}`)
        : h('span', { class: 'badge' }, sharers.includes(me) ? 'Even' : 'Not in this one');
  return h(
    'button',
    { type: 'button', class: 'row', onclick: () => costSheet(ctx, e.id) },
    h('span', { class: 'row__icon', 'aria-hidden': 'true' }, initial(e.title)),
    h(
      'span',
      { class: 'row__main' },
      h('span', { class: 'row__title' }, e.title),
      h('span', { class: 'row__sub' }, `${who(e.paidBy)} paid · ${people}`),
      h('span', null, badge),
    ),
    h('span', { class: 'row__amt' }, h('span', { class: 'money money--md' }, money(e.amount)), h('span', { class: 'row__chev', 'aria-hidden': 'true' }, '›')),
  );
}

/** Split costs into still-open and fully settled, newest first. */
export function sortCosts(ctx: Ctx) {
  const g = ctx.session.group;
  const cov = coverage(g);
  const newest = [...g.expenses].sort((a, b) => b.createdAt - a.createdAt);
  const open: Expense[] = [];
  const settled: Expense[] = [];
  for (const e of newest) ((cov.get(e.id)?.size ?? 0) === 0 ? settled : open).push(e);
  return { open, settled };
}

/* ---------- All costs ---------- */

export function allCostsSheet(ctx: Ctx) {
  track('all_costs_opened');
  const g = ctx.session.group;
  const money = moneyOf(g);
  const { open, settled } = sortCosts(ctx);
  const sheet = openSheet(
    `All costs · ${money(totalSpent(g))}`,
    open.length ? h('div', { class: 'section' }, h('h3', null, `Still being paid back (${open.length})`), h('div', { class: 'rows' }, open.map((e) => costRow(ctx, e)))) : null,
    settled.length ? h('div', { class: 'section' }, h('h3', null, `Settled (${settled.length})`), h('div', { class: 'rows rows--quiet' }, settled.map((e) => costRow(ctx, e, true)))) : null,
    !g.expenses.length ? h('p', { class: 'muted' }, 'No costs yet.') : null,
  );
  // Opening a cost from here replaces this sheet.
  sheet.body.addEventListener('click', (ev) => {
    if ((ev.target as Element).closest('button.row')) sheet.close();
  });
}

/* ---------- One cost ---------- */

const STATUS: Record<PersonStatus, { label: string; cls: string }> = {
  'paid-bill': { label: 'Paid the bill', cls: 'badge--group' },
  owed: { label: 'Paid the bill · waiting to be paid back', cls: 'badge--group' },
  settled: { label: 'Settled up', cls: 'badge--owed' },
  owes: { label: 'Not settled yet', cls: 'badge--owe' },
};

export function costSheet(ctx: Ctx, id: string) {
  const g = ctx.session.group;
  const e = g.expenses.find((x) => x.id === id);
  if (!e) return toast('That cost has been deleted.');
  track('cost_page_opened');
  const me = ctx.me!;
  const money = moneyOf(g);
  const { who, name } = namer(g, me);
  const view = costView(g, e);
  const sharers = view.people.filter((p) => p.share > 0);
  const everyone = e.split.kind === 'equal' && e.split.everyoneExcept;
  const each = sharers.length ? money(Math.round(e.amount / sharers.length)) : money(0);
  const added = new Date(e.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  const sheet = openSheet(
    e.title,
    h(
      'div',
      { class: 'cost-head' },
      h('span', { class: 'money money--lg' }, money(e.amount)),
      h('span', null, `${who(e.paidBy)} paid · added by ${e.createdBy === me ? 'you' : name(e.createdBy)} on ${added}`),
      view.settled ? h('span', { class: 'badge badge--owed' }, 'Everyone in this cost is settled up') : null,
    ),
    h(
      'div',
      { class: 'section' },
      h(
        'div',
        { class: 'section__title' },
        h('h3', null, `Split between ${sharers.length} ${sharers.length === 1 ? 'person' : 'people'}`),
        h('span', { class: 'small muted' }, `about ${each} each`),
      ),
      everyone ? h('p', { class: 'small muted' }, 'Split with everyone, so anyone who joins later shares it too.') : null,
      h(
        'ul',
        { class: 'people-list' },
        view.people.map((p) =>
          h(
            'li',
            null,
            h('span', { class: 'row__icon', 'aria-hidden': 'true' }, initial(name(p.id))),
            h('span', { class: 'people-list__main' }, h('b', null, p.id === me ? `${name(p.id)} (you)` : name(p.id)), h('span', { class: `badge ${STATUS[p.status].cls}` }, STATUS[p.status].label)),
            h('span', { class: 'money money--md' }, p.share ? money(p.share) : '–'),
          ),
        ),
      ),
      h('p', { class: 'small muted' }, 'Payments go against the whole group balance. We count them against each person\'s oldest costs first, so "Settled up" means they\'ve paid their share of this one.'),
    ),
    h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn btn--block', onclick: () => { sheet.close(); expenseSheet(ctx, e); } }, 'Edit this cost'),
      h('button', { type: 'button', class: 'btn btn--ghost btn--block', onclick: () => { sheet.close(); deleteCost(ctx, e); } }, 'Delete this cost'),
    ),
  );
}

/** Delete straight away, with Undo, and log it. */
function deleteCost(ctx: Ctx, e: Expense) {
  const me = ctx.me!;
  const money = moneyOf(ctx.session.group);
  ctx.session.update({ t: 'deleteExpense', id: e.id }, logOp(me, { t: 'cost-deleted', cost: e.id, title: e.title, amount: e.amount }));
  track('cost_deleted');
  toast(`Deleted ${e.title}, ${money(e.amount)}.`, {
    label: 'Undo',
    run: () => {
      track('cost_undo');
      ctx.session.update({ t: 'putExpense', expense: e }, logOp(me, { t: 'cost-restored', cost: e.id, title: e.title, amount: e.amount }));
      toast(`${e.title} is back.`);
    },
  });
}

/* ---------- Add or edit ---------- */

/**
 * One form: amount, what for, then "Paid by" and "Split between" as pills that
 * open to change them. The quick-add line at the top fills the same form.
 */
export function expenseSheet(ctx: Ctx, existing?: Expense) {
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { name } = namer(g, me);
  const symbol = money(0).replace(/[\d.,\s]/g, '') || '£';
  const allIds = g.members.map((m) => m.id);
  // Pick up anyone who joined on another phone before this cost is saved.
  void ctx.session.refresh();

  let paidBy: Id = existing?.paidBy ?? me;
  let among = new Set<Id>(existing?.split.kind === 'equal' ? participants(existing.split, allIds) : allIds);
  // 'everyone' = everyone now and anyone who joins later, minus anyone untoggled.
  // 'only' = exactly the people ticked.
  let mode: 'everyone' | 'only' = existing?.split.kind === 'equal' && !existing.split.everyoneExcept ? 'only' : 'everyone';

  const quick = h('input', { class: 'input', id: 'quick', type: 'text', placeholder: '48 dinner, everyone except Jo', autocomplete: 'off', enterkeyhint: 'done' });
  const chips = h('div', { class: 'parsed', 'aria-live': 'polite' });
  const amount = h('input', { class: 'input amount-input', id: 'amount', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', value: existing ? (existing.amount / 100).toFixed(2) : '' });
  const title = h('input', { class: 'input', id: 'title', type: 'text', maxlength: 60, placeholder: 'Dinner, taxi, tickets…', autocomplete: 'off', value: existing?.title ?? '' });
  const error = h('p', { class: 'error-text', role: 'alert' });

  // "Paid by" pill and its panel
  const payerPill = h('button', { type: 'button', class: 'pill-btn', 'aria-expanded': 'false', 'aria-controls': 'payer-panel' });
  const payerPanel = h('div', { class: 'toggles', id: 'payer-panel', role: 'group', 'aria-label': 'Paid by', hidden: true });
  // "Split between" pill and its panel
  const splitPill = h('button', { type: 'button', class: 'pill-btn', 'aria-expanded': 'false', 'aria-controls': 'split-panel' });
  const everyoneSwitch = h('button', { type: 'button', class: 'switch', role: 'switch' });
  const splitPeople = h('div', { class: 'toggles', role: 'group', 'aria-label': 'Split between' });
  const splitPanel = h('div', { class: 'stack', id: 'split-panel', hidden: true }, h('label', { class: 'switch-row' }, everyoneSwitch, h('span', null, 'Everyone, including anyone who joins later')), splitPeople);
  const each = h('p', { class: 'small muted', 'aria-live': 'polite' });

  const toggle = (pill: HTMLButtonElement, panel: HTMLElement) => {
    panel.hidden = !panel.hidden;
    pill.setAttribute('aria-expanded', String(!panel.hidden));
  };
  payerPill.addEventListener('click', () => toggle(payerPill, payerPanel));
  splitPill.addEventListener('click', () => toggle(splitPill, splitPanel));

  const splitLabel = () => {
    if (mode === 'everyone' && among.size === allIds.length) return 'Everyone';
    const out = allIds.filter((id) => !among.has(id));
    if (mode === 'everyone' && out.length <= 2 && among.size > out.length) return `Everyone except ${out.map(name).join(' and ')}`;
    if (among.size === 0) return 'Nobody yet';
    if (among.size <= 3) return [...among].map((id) => (id === me ? 'you' : name(id))).join(', ');
    return `${among.size} people`;
  };

  const draw = () => {
    replace(payerPill, h('span', { class: 'pill-btn__k' }, 'Paid by'), h('b', null, paidBy === me ? 'You' : name(paidBy)), h('span', { 'aria-hidden': 'true' }, '▾'));
    replace(splitPill, h('span', { class: 'pill-btn__k' }, 'Split between'), h('b', null, splitLabel()), h('span', { 'aria-hidden': 'true' }, '▾'));
    replace(
      payerPanel,
      g.members.map((m) =>
        h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(paidBy === m.id), onclick: () => { paidBy = m.id; toggle(payerPill, payerPanel); draw(); } }, m.id === me ? `${m.name} (you)` : m.name),
      ),
    );
    const all = mode === 'everyone';
    everyoneSwitch.setAttribute('aria-checked', String(all));
    everyoneSwitch.onclick = () => {
      mode = all ? 'only' : 'everyone';
      among = all ? new Set() : new Set(allIds);
      draw();
    };
    replace(
      splitPeople,
      g.members.map((m) =>
        h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(among.has(m.id)), onclick: () => { if (among.has(m.id)) among.delete(m.id); else among.add(m.id); draw(); } }, m.id === me ? `${m.name} (you)` : m.name),
      ),
    );
    const p = parseAmount(amount.value);
    each.textContent = p && among.size ? `${money(Math.round(p / among.size))} each for ${among.size} ${among.size === 1 ? 'person' : 'people'}.` : '';
  };
  amount.addEventListener('input', draw);

  quick.addEventListener('input', () => {
    const d = parseQuickAdd(quick.value, g.members, me);
    if (d.amount !== null) amount.value = (d.amount / 100).toFixed(2);
    if (d.title) title.value = d.title;
    paidBy = d.paidBy ?? me;
    among = new Set(d.among);
    mode = d.mode === 'only' ? 'only' : 'everyone';
    draw();
    replace(chips, d.unknown.map((u) => h('span', { class: 'badge badge--owe' }, `Who's ${u}? Not in this group`)));
  });

  const save = h('button', { type: 'submit', class: 'btn btn--primary btn--lg btn--block' }, existing ? 'Save changes' : 'Add it');
  const form = h(
    'form',
    { class: 'stack', novalidate: true },
    existing
      ? null
      : h('div', { class: 'field quick-field' }, h('label', { class: 'field__label', for: 'quick' }, 'Quick add: type it like you’d say it'), quick, chips),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'amount' }, 'How much'), h('div', { class: 'money-wrap', 'data-symbol': symbol }, amount)),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'title' }, 'What for'), title),
    h('div', { class: 'stack' }, payerPill, payerPanel, splitPill, splitPanel, each),
    error,
    save,
  );
  draw();

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const pence = parseAmount(amount.value);
    const t = title.value.trim() || 'Something';
    if (!pence) {
      error.textContent = 'How much was it? Type an amount like 48 or 12.50.';
      return amount.focus();
    }
    if (pence > 10_000_000) return void (error.textContent = 'That looks too big. Check the amount.');
    if (among.size === 0) {
      if (splitPanel.hidden) toggle(splitPill, splitPanel);
      return void (error.textContent = 'Pick at least one person to split it between.');
    }
    const now = Date.now();
    // Use the latest member list: someone may have joined while this sheet was open.
    const latest = ctx.session.group.members.map((m) => m.id);
    const known = new Set(allIds);
    // If most people were untoggled, it's really "just these people": don't pull newcomers in.
    const isEveryone = mode === 'everyone' && among.size > allIds.length / 2;
    const split: Expense['split'] = isEveryone
      ? { kind: 'equal', among: latest.filter((id) => among.has(id) || !known.has(id)), everyoneExcept: allIds.filter((id) => !among.has(id)) }
      : { kind: 'equal', among: allIds.filter((id) => among.has(id)) };
    const expense: Expense = {
      id: existing?.id ?? newId(),
      title: t,
      amount: pence,
      paidBy,
      split,
      createdAt: existing?.createdAt ?? now,
      createdBy: existing?.createdBy ?? me,
      updatedAt: now,
    };
    ctx.session.update(
      { t: 'putExpense', expense },
      logOp(me, { t: existing ? 'cost-edited' : 'cost-added', cost: expense.id, title: t, amount: pence }),
    );
    track(existing ? 'cost_edited' : quick.value.trim() ? 'cost_added_quick' : 'cost_added_form');
    sheet.close();
    toast(existing ? `Saved ${t}.` : `Added ${t}, ${money(pence)}.`);
  });

  const sheet = openSheet(existing ? `Edit ${existing.title}` : 'Add a cost', form);
  (existing ? amount : quick).focus();
}
