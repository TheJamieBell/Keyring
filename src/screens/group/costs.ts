/**
 * Costs: the short list on the main screen, the full list, a cost's own page
 * (who shares it and where each person stands), and the add/edit form.
 */
import { netBalances, participants } from '../../core/balances';
import { activityLog, costView, coverage, type PersonStatus } from '../../core/insights';
import { CURRENCIES, convert, crossRate, digits, formatRate, impliedRate, type Rates } from '../../core/currency';
import type { Expense, ForeignAmount, Group, Id } from '../../core/model';
import { formatMoney, parseAmount, toInput } from '../../core/money';
import { loadRates } from '../../sync/rates';
import { newId, type ExpensePatch, type Op } from '../../core/ops';
import { parseQuickAdd, type QuickAddDraft } from '../../core/quickadd';
import { totalSpent } from '../../core/summary';
import { h, replace, toast } from '../../ui/dom';
import { openSheet, type Sheet } from '../../ui/sheet';
import type { GroupSession } from '../../sync/session';
import { track } from '../../analytics/track';
import { initial, logOp, moneyOf, namer, unsavedCostIds, type Ctx } from './ctx';

/** How many open costs the main screen shows before "See all costs". */
export const COSTS_ON_HOME = 4;

/* ---------- One row ---------- */

export function costRow(ctx: Ctx, e: Expense, settled = false, cov = coverage(ctx.session.group), unsaved = unsavedCostIds(ctx.session)) {
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { who } = namer(g, me);
  const ids = g.members.map((m) => m.id);
  const sharers = e.split.kind === 'equal' ? participants(e.split, ids) : ids;
  const count = sharers.length;
  const people = count === ids.length ? 'everyone' : `${count} ${count === 1 ? 'person' : 'people'}`;
  const single = netBalances({ members: g.members, expenses: [e], settlements: [] }).get(me) ?? 0;
  // Your share counts as paid once your payments cover it (oldest costs first).
  const sharePaid = single < 0 && !(cov.get(e.id)?.has(me) ?? true);
  const badge = settled
    ? h('span', { class: 'badge' }, 'Settled')
    : single > 0
      ? h('span', { class: 'badge badge--owed' }, `You're owed ${money(single)}`)
      : sharePaid
        ? h('span', { class: 'badge' }, 'Your share is paid')
        : single < 0
          ? h('span', { class: 'badge badge--owe' }, `Your share ${money(-single)}`)
          : h('span', { class: 'badge' }, sharers.includes(me) ? 'Even' : 'Not in this one');
  return h(
    'button',
    { type: 'button', class: 'row', 'data-k': `cost:${e.id}`, onclick: () => costSheet(ctx, e.id) },
    h('span', { class: 'row__icon', 'aria-hidden': 'true' }, initial(e.title)),
    h(
      'span',
      { class: 'row__main' },
      h('span', { class: 'row__title' }, e.title),
      h('span', { class: 'row__sub' }, `${who(e.paidBy)} paid${e.fx ? ` ${formatMoney(e.fx.amount, e.fx.currency)}` : ''} · ${people}`),
      h('span', { class: 'row__badges' }, badge, unsaved.has(e.id) ? h('span', { class: 'unsaved' }, 'Not saved yet') : null),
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
  const cov = coverage(g);
  const unsaved = unsavedCostIds(ctx.session);
  const sheet = openSheet(
    `All costs · ${money(totalSpent(g))}`,
    open.length ? h('div', { class: 'section' }, h('h3', null, `Still being paid back (${open.length})`), h('div', { class: 'rows' }, open.map((e) => costRow(ctx, e, false, cov, unsaved)))) : null,
    settled.length ? h('div', { class: 'section' }, h('h3', null, `Settled (${settled.length})`), h('div', { class: 'rows rows--quiet' }, settled.map((e) => costRow(ctx, e, true, cov, unsaved)))) : null,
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
      e.fx ? h('span', { class: 'small muted' }, fxLine(e.fx, g.currency)) : null,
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
  watchCost(ctx, sheet, id, () => {});
}

/** "Ben deleted this cost just now." from the newest log line about it. */
function deletedLine(ctx: Ctx, id: string): string {
  const g = ctx.session.group;
  const a = activityLog(g).find((x) => x.t === 'cost-deleted' && x.cost === id);
  return a ? `${namer(g, ctx.me).who(a.by)} deleted this cost just now.` : 'This cost was deleted just now.';
}

/**
 * Keep an open sheet about one cost in step with the live group. If the cost
 * is deleted elsewhere the sheet says so and can't save it back; otherwise
 * `changed` is told about the newer version.
 */
function watchCost(ctx: Ctx, sheet: Sheet, id: string, changed: (live: Expense) => void): { dead: () => boolean } {
  let dead = false;
  const check = () => {
    if (dead) return;
    const live = ctx.session.group.expenses.find((x) => x.id === id);
    if (!live) {
      dead = true;
      const close = h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: () => sheet.close() }, 'Close');
      replace(sheet.body, h('div', { class: 'cost-gone', role: 'status' }, h('p', null, deletedLine(ctx, id))), close);
      close.focus({ preventScroll: true });
      return;
    }
    changed(live);
  };
  const off = ctx.session.subscribe(check);
  sheet.el.addEventListener('close', () => off());
  return { dead: () => dead };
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

/* ---------- Other currencies ---------- */

const shortDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** "Paid €48, converted at €1 = £0.8321 (European Central Bank rate, 2 Dec)." */
export function fxLine(fx: ForeignAmount, base: string): string {
  const one = formatMoney(10 ** digits(fx.currency), fx.currency);
  const where = fx.source === 'own' ? "the payer's bank rate" : `European Central Bank rate${fx.date ? `, ${shortDate(fx.date)}` : ''}`;
  return `Paid ${formatMoney(fx.amount, fx.currency)}, converted at ${one} = ${symbolOf(base)}${formatRate(fx.rate)} (${where}).`;
}

/** The group's currency first, then ones this group has used (most recent first), then the rest A to Z. */
function currencyOrder(g: Group): string[] {
  const used = [...g.expenses].sort((a, b) => b.createdAt - a.createdAt).map((e) => e.fx?.currency).filter((c): c is string => !!c);
  return [...new Set([g.currency, ...used, ...Object.keys(CURRENCIES).sort()])];
}

/** The currency of the most recently added cost: on a trip abroad, most costs are in the same one. */
function lastCurrency(g: Group): string {
  const last = [...g.expenses].sort((a, b) => b.createdAt - a.createdAt)[0];
  return last?.fx?.currency ?? g.currency;
}

/** Just the symbol, e.g. "€", "$", "¥". */
function symbolOf(code: string): string {
  try {
    const parts = new Intl.NumberFormat('en-GB', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? code;
  } catch {
    return code;
  }
}

/* ---------- Add or edit ---------- */

/** What a half-typed new cost keeps if its sheet is closed. Memory only, one per group, never stored. */
interface Draft {
  quick: string;
  amount: string;
  cur: string;
  bank: string;
  title: string;
  paidBy: Id | null;
  payerPicked: boolean;
  among: Id[];
  mode: 'everyone' | 'only';
}
const drafts = new Map<string, Draft>();

/**
 * Wait to hear whether these ops reached the server. 'saved' once they're no
 * longer pending; 'waiting' if saving is stuck (offline, full, failing) or slow.
 */
function outcome(session: GroupSession, ops: Op[]): Promise<'saved' | 'waiting'> {
  return new Promise((resolve) => {
    let off = () => {};
    const timer = window.setTimeout(() => done('waiting'), 6000);
    function done(r: 'saved' | 'waiting') {
      window.clearTimeout(timer);
      off();
      resolve(r);
    }
    const check = () => {
      if (!ops.some((op) => session.pending.includes(op))) return done('saved');
      if (session.state === 'offline' || session.state === 'full' || session.state === 'error' || session.state === 'gone') done('waiting');
    };
    off = session.subscribe(check);
    check();
  });
}

const sameSet = (a: Iterable<Id>, b: Iterable<Id>) => [...a].sort().join(',') === [...b].sort().join(',');

/**
 * One form: amount, what for, then "Paid by" and "Split between" as pills that
 * open to change them. The quick-add line at the top fills the same form.
 *
 * Editing sends only the fields you changed (patchExpense), so someone else's
 * change to another field is kept. While the sheet is open it follows the live
 * group: untouched fields update quietly, a field you're editing gets a notice,
 * and a cost deleted elsewhere can't be saved back.
 */
export function expenseSheet(ctx: Ctx, existing?: Expense) {
  const g = ctx.session.group;
  const me = ctx.me!;
  const money = moneyOf(g);
  const { name, who } = namer(g, me);
  const base = g.currency;
  const groupId = ctx.session.id;
  const draft = existing ? undefined : drafts.get(groupId);
  // The version this edit started from. Untouched fields follow the live group.
  const liveAtOpen = existing && g.expenses.find((x) => x.id === existing.id);
  if (existing && !liveAtOpen) return void toast(deletedLine(ctx, existing.id));
  let snap: Expense | undefined = liveAtOpen ? structuredClone(liveAtOpen) : undefined;
  let cur = draft?.cur ?? (snap ? (snap.fx?.currency ?? base) : lastCurrency(g));
  let rates: Rates | null = null;
  let ratesFailed = false;
  const allIds = g.members.map((m) => m.id);
  // Pick up anyone who joined on another phone before this cost is saved.
  void ctx.session.refresh();

  const splitOf = (e: Expense) => ({
    among: new Set<Id>(e.split.kind === 'equal' ? participants(e.split, allIds) : allIds),
    mode: (e.split.kind === 'equal' && !e.split.everyoneExcept ? 'only' : 'everyone') as 'everyone' | 'only',
  });
  let paidBy: Id | null = draft ? draft.paidBy : (snap?.paidBy ?? me);
  let payerPicked = draft?.payerPicked ?? false;
  let among = draft ? new Set<Id>(draft.among) : snap ? splitOf(snap).among : new Set<Id>(allIds);
  // 'everyone' = everyone now and anyone who joins later, minus anyone untoggled.
  // 'only' = exactly the people ticked.
  let mode: 'everyone' | 'only' = draft?.mode ?? (snap ? splitOf(snap).mode : 'everyone');

  const amountText = (e: Expense) => (e.fx ? toInput(e.fx.amount, digits(e.fx.currency)) : toInput(e.amount));
  const bankText = (e: Expense) => (e.fx?.source === 'own' ? toInput(e.amount) : '');

  const quick = h('input', { class: 'input', id: 'quick', type: 'text', placeholder: '48 dinner, everyone except Jo', autocomplete: 'off', enterkeyhint: 'done', value: draft?.quick ?? '' });
  const chips = h('div', { class: 'parsed', 'aria-live': 'polite' });
  const amount = h('input', { class: 'input amount-input', id: 'amount', type: 'text', inputmode: 'decimal', placeholder: '0.00', autocomplete: 'off', enterkeyhint: 'next', value: draft?.amount ?? (snap ? amountText(snap) : '') });
  const currency = h(
    'select',
    { class: 'input currency-select', id: 'currency', 'aria-label': 'Currency' },
    currencyOrder(g).map((c) => h('option', { value: c, title: CURRENCIES[c] ?? c }, c)),
  ) as HTMLSelectElement;
  currency.value = cur;
  const wrap = h('div', { class: 'money-wrap' }, amount);
  // Shown for other currencies: what it comes to in the group's currency, and the bank's figure if they have it.
  const fxNote = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const bank = h('input', { class: 'input', id: 'bank', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Optional', value: draft?.bank ?? (snap ? bankText(snap) : '') });
  const bankField = h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'bank' }, `What it cost in ${base}, if your bank shows it`), bank, h('p', { class: 'small muted' }, 'Use this to match your statement exactly. Otherwise we use the European Central Bank rate.'));
  const fxBox = h('div', { class: 'stack fx-box' }, fxNote, bankField);
  const title = h('input', { class: 'input', id: 'title', type: 'text', maxlength: 60, placeholder: 'Dinner, taxi, tickets…', autocomplete: 'off', enterkeyhint: 'next', value: draft?.title ?? snap?.title ?? '' });
  const error = h('p', { class: 'error-text', role: 'alert' });
  // Someone else changed a field you're editing: said here, above the save button.
  const notice = h('div', { class: 'edit-notice', role: 'status' });
  amount.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      title.focus();
    }
  });

  // What the form started with, to tell which fields you've changed.
  const start = {
    amount: amount.value,
    cur,
    bank: bank.value,
    title: title.value.trim(),
    paidBy,
    among: new Set(among),
    mode,
  };
  const dirty = {
    amount: () => amount.value !== start.amount || cur !== start.cur || bank.value !== start.bank,
    title: () => title.value.trim() !== start.title,
    paidBy: () => paidBy !== start.paidBy,
    split: () => mode !== start.mode || !sameSet(among, start.among),
  };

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
    replace(payerPill, h('span', { class: 'pill-btn__k' }, 'Paid by'), h('b', null, paidBy === null ? 'Pick who paid' : paidBy === me ? 'You' : name(paidBy)), h('span', { 'aria-hidden': 'true' }, '▾'));
    replace(splitPill, h('span', { class: 'pill-btn__k' }, 'Split between'), h('b', null, splitLabel()), h('span', { 'aria-hidden': 'true' }, '▾'));
    replace(
      payerPanel,
      g.members.map((m) =>
        h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(paidBy === m.id), onclick: () => { paidBy = m.id; payerPicked = true; clearPayerChip(); toggle(payerPill, payerPanel); draw(); } }, m.id === me ? `${m.name} (you)` : m.name),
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
    const p = converted().amount;
    each.textContent = p && among.size ? `${money(Math.round(p / among.size))} each for ${among.size} ${among.size === 1 ? 'person' : 'people'}.` : '';
    drawFx();
  };
  amount.addEventListener('input', draw);
  bank.addEventListener('input', draw);
  currency.addEventListener('change', () => setCurrency(currency.value));

  /**
   * What this cost comes to in the group's currency, and how. For the group's own
   * currency it's just the typed amount. Otherwise: the bank's figure if given,
   * else the stored rate when editing (so a cost doesn't change on its own), else today's ECB rate.
   */
  function converted(): { amount: number | null; fx?: ForeignAmount; problem?: string } {
    if (cur === base) return { amount: parseAmount(amount.value) };
    const foreign = parseAmount(amount.value, digits(cur));
    if (!foreign) return { amount: null };
    const own = bank.value.trim() ? parseAmount(bank.value) : null;
    if (bank.value.trim() && !own) return { amount: null, problem: `Type what it cost in ${base} like 41.30, or leave it empty.` };
    if (own) return { amount: own, fx: { currency: cur, amount: foreign, rate: impliedRate(foreign, cur, own, base), source: 'own' } };
    const kept = snap?.fx?.currency === cur && snap.fx.source === 'ecb' ? snap.fx : null;
    if (kept) return { amount: convert(foreign, cur, base, kept.rate), fx: { ...kept, amount: foreign } };
    const rate = rates && crossRate(rates, cur, base);
    if (!rate) return { amount: null, problem: ratesFailed ? `We couldn't get today's exchange rates. Type what it cost in ${base} below.` : 'Getting today’s exchange rate…' };
    return { amount: convert(foreign, cur, base, rate), fx: { currency: cur, amount: foreign, rate, source: 'ecb', date: rates!.date } };
  }

  function drawFx() {
    wrap.setAttribute('data-symbol', symbolOf(cur));
    amount.placeholder = digits(cur) ? '0.00' : '0';
    fxBox.hidden = cur === base;
    if (cur === base) return;
    const c = converted();
    fxNote.textContent = c.problem ?? (c.amount && c.fx ? `Comes to ${money(c.amount)}. ${fxLine(c.fx, base).replace(/^Paid [^,]+, c/, 'C')}` : `Type the amount in ${cur}. We'll convert it to ${base}.`);
  }

  function setCurrency(code: string) {
    cur = code;
    currency.value = code;
    if (cur !== base && !rates) {
      void loadRates().then((r) => {
        rates = r;
        ratesFailed = !r;
        draw();
      });
    }
    draw();
  }

  /* Quick add: names it can't place are shown, and a payer it can't place is never "you". */
  let payerChip: HTMLElement[] = [];
  function clearPayerChip() {
    payerChip.forEach((x) => x.remove());
    payerChip = [];
  }
  function drawChips(d: QuickAddDraft) {
    payerChip = [];
    const items: HTMLElement[] = [];
    for (const u of d.unknown) {
      const chip = h('span', { class: 'badge badge--owe' }, `Who's ${u}? Not in this group`);
      items.push(chip);
      if (u !== d.payerUnknown) continue;
      payerChip.push(chip);
      if (d.payerSuggest) {
        const id = d.payerSuggest;
        const btn = h('button', { type: 'button', class: 'btn btn--sm suggest-btn', onclick: () => {
          paidBy = id;
          payerPicked = true;
          clearPayerChip();
          draw();
          payerPill.focus();
        } }, `Did you mean ${name(id)}?`);
        items.push(btn);
        payerChip.push(btn);
      }
    }
    replace(chips, items);
  }

  quick.addEventListener('input', () => {
    const d = parseQuickAdd(quick.value, g.members, me, base);
    // A typed currency ("€48", "£12") picks it; a plain number keeps whichever is picked.
    if (d.currency && d.currency !== cur) setCurrency(d.currency);
    if (d.amount !== null) amount.value = toInput(d.amount, digits(d.currency ?? cur));
    if (d.title) title.value = d.title;
    if (d.payerUnknown) {
      if (!payerPicked) paidBy = null;
    } else if (d.paidBy) paidBy = d.paidBy;
    else if (!payerPicked) paidBy = me;
    among = new Set(d.among);
    mode = d.mode === 'only' ? 'only' : 'everyone';
    draw();
    drawChips(d);
  });
  if (draft?.quick) drawChips(parseQuickAdd(draft.quick, g.members, me, base));

  const save = h('button', { type: 'submit', class: 'btn btn--primary btn--lg btn--block' }, existing ? 'Save changes' : 'Add it');
  const form = h(
    'form',
    { class: 'stack cost-form', novalidate: true },
    existing
      ? null
      : h('div', { class: 'field quick-field' }, h('label', { class: 'field__label', for: 'quick' }, 'Quick add: type it like you’d say it'), quick, chips),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'amount' }, 'How much'), h('div', { class: 'amount-row' }, currency, wrap)),
    fxBox,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'title' }, 'What for'), title),
    h('div', { class: 'stack' }, payerPill, payerPanel, splitPill, splitPanel, each),
    error,
    h('div', { class: 'sheet-foot' }, notice, save),
  );
  setCurrency(cur);

  let saved = false;
  let watch: { dead: () => boolean } = { dead: () => false };

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (watch.dead()) return;
    const c = converted();
    const pence = c.amount;
    const t = title.value.trim() || 'Something';
    if (!pence) {
      if (c.problem) {
        error.textContent = c.problem;
        return bank.focus();
      }
      error.textContent = digits(cur) ? 'How much was it? Type an amount like 48 or 12.50.' : 'How much was it? Type an amount like 3000.';
      return amount.focus();
    }
    if (pence > 10_000_000) return void (error.textContent = 'That looks too big. Check the amount.');
    if (paidBy === null) {
      if (payerPanel.hidden) toggle(payerPill, payerPanel);
      error.textContent = 'Who paid? Pick them from the list.';
      return payerPill.focus();
    }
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

    const stuckBefore = !navigator.onLine || (ctx.session.state !== 'saved' && ctx.session.state !== 'saving');
    let ops: Op[];
    let id: string;
    if (snap) {
      // Only what you changed, so a change someone else made to another field survives.
      const fields: ExpensePatch = {};
      if (dirty.title()) fields.title = t;
      if (dirty.amount()) {
        fields.amount = pence;
        fields.fx = c.fx;
      }
      if (dirty.paidBy()) fields.paidBy = paidBy;
      if (dirty.split()) fields.split = split;
      saved = true;
      sheet.close();
      if (!Object.keys(fields).length) return void toast('Nothing changed.');
      id = snap.id;
      const shownTitle = fields.title ?? ctx.session.group.expenses.find((x) => x.id === id)?.title ?? t;
      const shownAmount = fields.amount ?? ctx.session.group.expenses.find((x) => x.id === id)?.amount ?? pence;
      ops = [{ t: 'patchExpense', id, fields, at: now }, logOp(me, { t: 'cost-edited', cost: id, title: shownTitle, amount: shownAmount })];
      track('cost_edited');
      ctx.view.justSaved = { id, until: now + 1400, focus: true };
      ctx.session.update(...ops);
      void tellOutcome(shownTitle, shownAmount, 'Updated');
    } else {
      const expense: Expense = {
        id: newId(),
        title: t,
        amount: pence,
        paidBy,
        split,
        createdAt: now,
        createdBy: me,
        updatedAt: now,
        ...(c.fx ? { fx: c.fx } : {}),
      };
      id = expense.id;
      ops = [{ t: 'putExpense', expense }, logOp(me, { t: 'cost-added', cost: id, title: t, amount: pence })];
      track(quick.value.trim() ? 'cost_added_quick' : 'cost_added_form');
      saved = true;
      drafts.delete(groupId);
      ctx.view.justSaved = { id, until: now + 1400, focus: true };
      ctx.session.update(...ops);
      sheet.close();
      void tellOutcome(t, pence, 'Added');
    }

    /** "Added" only once it's really saved; otherwise say it's on this device. */
    async function tellOutcome(what: string, p: number, verb: 'Added' | 'Updated') {
      const r = stuckBefore ? 'waiting' : await outcome(ctx.session, ops);
      if (r === 'saved') toast(`${verb} ${what}, ${money(p)}.`);
      else toast(`${what}, ${money(p)} is on this device. It saves when you're back online.`);
    }
  });

  const sheet = openSheet(existing ? `Edit ${existing.title}` : 'Add a cost', form);

  sheet.el.addEventListener('close', () => {
    if (saved) {
      // The sheet hands focus back to what opened it; the new row is the better place.
      const js = ctx.view.justSaved;
      const row = js && ctx.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(`cost:${js.id}`)}"]`);
      if (row) row.focus({ preventScroll: true });
      return;
    }
    if (existing || watch.dead()) return;
    const isDirty = !!(quick.value.trim() || amount.value.trim() || title.value.trim() || bank.value.trim()) || paidBy !== me || mode !== 'everyone' || among.size !== allIds.length;
    if (!isDirty) return void drafts.delete(groupId);
    drafts.set(groupId, { quick: quick.value, amount: amount.value, cur, bank: bank.value, title: title.value, paidBy, payerPicked, among: [...among], mode });
    toast('Cost not saved yet.', { label: 'Reopen', run: () => expenseSheet(ctx) });
  });

  if (snap) {
    const editedBy = (id: string) => {
      const a = activityLog(ctx.session.group).find((x) => x.t === 'cost-edited' && x.cost === id);
      return a ? who(a.by) : 'Someone';
    };
    const notices = new Map<string, string>();
    watch = watchCost(ctx, sheet, snap.id, (live) => {
      const was = snap!;
      const by = editedBy(live.id);
      const lname = namer(ctx.session.group, me).name;
      const amountChanged = live.amount !== was.amount || JSON.stringify(live.fx ?? null) !== JSON.stringify(was.fx ?? null);
      const titleChanged = live.title !== was.title;
      const payerChanged = live.paidBy !== was.paidBy;
      const splitChanged = JSON.stringify(live.split) !== JSON.stringify(was.split);
      if (!amountChanged && !titleChanged && !payerChanged && !splitChanged) return;
      const next = { ...was };
      if (amountChanged) {
        if (dirty.amount()) notices.set('amount', `${by} changed the amount to ${money(live.amount)} while you were editing.`);
        else {
          // Quietly follow their change to a field you haven't touched.
          next.amount = live.amount;
          if (live.fx) next.fx = live.fx;
          else delete next.fx;
          amount.value = start.amount = amountText(live);
          bank.value = start.bank = bankText(live);
          start.cur = live.fx?.currency ?? base;
          setCurrency(start.cur);
        }
      }
      if (titleChanged) {
        if (dirty.title()) notices.set('title', `${by} renamed it to ${live.title} while you were editing.`);
        else {
          next.title = live.title;
          title.value = start.title = live.title;
        }
      }
      if (payerChanged) {
        if (dirty.paidBy()) notices.set('paidBy', `${by} changed who paid to ${live.paidBy === me ? 'you' : lname(live.paidBy)} while you were editing.`);
        else {
          next.paidBy = live.paidBy;
          paidBy = start.paidBy = live.paidBy;
        }
      }
      if (splitChanged) {
        if (dirty.split()) notices.set('split', `${by} changed who shares it while you were editing.`);
        else {
          next.split = live.split;
          const sp = splitOf(live);
          among = sp.among;
          start.among = new Set(sp.among);
          mode = start.mode = sp.mode;
        }
      }
      snap = next;
      draw();
      replace(notice, [...notices.values()].map((text) => h('p', null, text)));
    });
  }

  (existing ? amount : quick).focus();
}
