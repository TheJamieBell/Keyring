/**
 * Plain-English views of the group's numbers: how a balance was reached,
 * where each cost stands, and the activity log as sentences.
 */
import { expenseShares, netBalances } from './balances';
import type { Activity, Expense, Group, Id } from './model';
import { formatMoney } from './money';
import { memberName } from './summary';

/* ---------- How we got this ---------- */

export interface Breakdown {
  /** Costs this person paid for, total. */
  paid: number;
  /** This person's share of every cost, total. */
  share: number;
  /** Repayments this person has sent. */
  sent: number;
  /** Repayments this person has received. */
  received: number;
  /** paid - share + sent - received. Positive = owed, negative = owes. */
  net: number;
  lines: { expense: Expense; paid: number; share: number }[];
}

export function breakdown(g: Group, id: Id): Breakdown {
  const order = new Map(g.members.map((m, i) => [m.id, i] as const));
  const lines: Breakdown['lines'] = [];
  let paid = 0, share = 0, sent = 0, received = 0;
  for (const e of g.expenses) {
    if (!order.has(e.paidBy)) continue;
    const shares = expenseShares(e, order);
    const mine = shares.get(id) ?? 0;
    const shared = [...shares.values()].reduce((a, b) => a + b, 0);
    const p = e.paidBy === id ? shared : 0;
    if (p || mine) lines.push({ expense: e, paid: p, share: mine });
    paid += p;
    share += mine;
  }
  for (const s of g.settlements) {
    if (!order.has(s.from) || !order.has(s.to)) continue;
    if (s.from === id) sent += s.amount;
    if (s.to === id) received += s.amount;
  }
  return { paid, share, sent, received, net: paid - share + sent - received, lines };
}

/* ---------- Where a cost stands ---------- */

export type PersonStatus = 'paid-bill' | 'settled' | 'owes' | 'owed';

export interface CostView {
  /** Everyone with a share, plus the payer, in member order. */
  people: { id: Id; share: number; status: PersonStatus }[];
  /** True when every person with a share has covered it. */
  settled: boolean;
}

/**
 * Who has covered their share of which cost.
 *
 * Payments go against the whole group balance, not a particular cost, so each
 * person's money in (bills they paid + repayments sent − repayments received)
 * is applied to their shares oldest cost first. A cost stays settled once
 * covered, even when newer costs are added later.
 *
 * Returns, per expense id, the people who have NOT yet covered their share.
 */
export function coverage(g: Group): Map<string, Set<Id>> {
  const order = new Map(g.members.map((m, i) => [m.id, i] as const));
  const credit = new Map<Id, number>(g.members.map((m) => [m.id, 0]));
  const add = (id: Id, v: number) => credit.has(id) && credit.set(id, credit.get(id)! + v);
  const ordered = [...g.expenses].filter((e) => order.has(e.paidBy)).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const shares = new Map(ordered.map((e) => [e.id, expenseShares(e, order)] as const));
  for (const e of ordered) add(e.paidBy, [...shares.get(e.id)!.values()].reduce((a, b) => a + b, 0));
  for (const s of g.settlements) {
    if (!order.has(s.from) || !order.has(s.to)) continue;
    add(s.from, s.amount);
    add(s.to, -s.amount);
  }
  const used = new Map<Id, number>();
  const out = new Map<string, Set<Id>>();
  for (const e of ordered) {
    const open = new Set<Id>();
    for (const [id, share] of shares.get(e.id)!) {
      if (share <= 0) continue;
      const cum = (used.get(id) ?? 0) + share;
      used.set(id, cum);
      if ((credit.get(id) ?? 0) < cum) open.add(id);
    }
    out.set(e.id, open);
  }
  return out;
}

export function costView(g: Group, e: Expense, cov = coverage(g), net = netBalances(g)): CostView {
  const order = new Map(g.members.map((m, i) => [m.id, i] as const));
  const shares = expenseShares(e, order);
  const open = cov.get(e.id) ?? new Set<Id>();
  const ids = g.members.map((m) => m.id).filter((id) => shares.has(id) || id === e.paidBy);
  const people = ids.map((id) => {
    const status: PersonStatus =
      id === e.paidBy ? ((net.get(id) ?? 0) > 0 ? 'owed' : 'paid-bill') : open.has(id) ? 'owes' : 'settled';
    return { id, share: shares.get(id) ?? 0, status };
  });
  return { people, settled: open.size === 0 };
}

/* ---------- Activity as sentences ---------- */

export function activityText(g: Group, a: Activity, me?: Id): string {
  const who = (id: Id) => (id === me ? 'You' : memberName(g, id));
  const whom = (id: Id) => (id === me ? 'you' : memberName(g, id));
  const money = (p: number) => formatMoney(p, g.currency);
  switch (a.t) {
    case 'created':
      return `${who(a.by)} started the group`;
    case 'cost-added':
      return `${who(a.by)} added ${a.title}, ${money(a.amount)}`;
    case 'cost-edited':
      return `${who(a.by)} changed ${a.title} to ${money(a.amount)}`;
    case 'cost-deleted':
      return `${who(a.by)} deleted ${a.title}, ${money(a.amount)}`;
    case 'cost-restored':
      return `${who(a.by)} put back ${a.title}, ${money(a.amount)}`;
    case 'paid':
      return a.by === a.from || a.by === a.to
        ? `${who(a.from)} paid ${whom(a.to)} ${money(a.amount)}`
        : `${who(a.by)} recorded ${memberName(g, a.from)} paying ${whom(a.to)} ${money(a.amount)}`;
    case 'payment-removed':
      return `${who(a.by)} removed a ${money(a.amount)} payment from ${memberName(g, a.from)} to ${whom(a.to)}`;
    case 'joined':
      return `${who(a.member)} joined`;
    case 'person-added':
      return `${who(a.by)} added ${memberName(g, a.member)} to the group`;
  }
}

/**
 * The group's log, newest first. Groups made before the log existed get one
 * rebuilt from their costs and payments.
 */
export function activityLog(g: Group): Activity[] {
  if (g.activity?.length) return [...g.activity].reverse();
  const rebuilt: Activity[] = [
    ...g.expenses.map((e) => ({ id: `c-${e.id}`, at: e.createdAt, by: e.createdBy, t: 'cost-added' as const, cost: e.id, title: e.title, amount: e.amount })),
    ...g.settlements.map((s) => ({ id: `s-${s.id}`, at: s.createdAt, by: s.createdBy, t: 'paid' as const, from: s.from, to: s.to, amount: s.amount })),
  ];
  return rebuilt.sort((a, b) => b.at - a.at);
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "12 Nov". */
export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172_800) return 'yesterday';
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
