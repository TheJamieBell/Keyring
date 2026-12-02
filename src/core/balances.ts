/**
 * Balances and debt simplification.
 *
 * net[m] > 0 means m is owed money; net[m] < 0 means m owes money.
 * Every expense and settlement keeps the sum of all nets at exactly zero.
 */
import type { EqualSplit, Expense, Group, Id, Settlement } from './model';
import { splitEvenly } from './money';

export interface Transfer {
  from: Id;
  to: Id;
  amount: number;
}

/** Small stable hash so the "extra penny" rotates between expenses instead of always hitting the same person. */
function rotation(seed: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return n === 0 ? 0 : (h >>> 0) % n;
}

/** Share `total` equally among `ids` (kept in member order), rotating who gets the odd pennies by `seed`. */
function shareAmong(total: number, ids: Id[], order: Map<Id, number>, seed: string): Map<Id, number> {
  const sorted = [...new Set(ids)].filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
  const out = new Map<Id, number>();
  if (sorted.length === 0) return out;
  const r = rotation(seed, sorted.length);
  const rotated = [...sorted.slice(r), ...sorted.slice(0, r)];
  const parts = splitEvenly(total, rotated.length);
  rotated.forEach((id, i) => out.set(id, parts[i]!));
  return out;
}

/** Who shares an equal split, in member order. */
export function participants(split: EqualSplit, memberIds: Id[]): Id[] {
  if (split.everyoneExcept) {
    const out = new Set(split.everyoneExcept);
    return memberIds.filter((id) => !out.has(id));
  }
  const inSplit = new Set(split.among);
  return memberIds.filter((id) => inSplit.has(id));
}

/** How much each member owes for one expense. Values add up to exactly `expense.amount`. */
export function expenseShares(expense: Expense, order: Map<Id, number>): Map<Id, number> {
  const owed = new Map<Id, number>();
  const add = (m: Map<Id, number>) => m.forEach((v, k) => owed.set(k, (owed.get(k) ?? 0) + v));

  if (expense.split.kind === 'equal') {
    add(shareAmong(expense.amount, participants(expense.split, [...order.keys()]), order, expense.id));
  } else {
    let covered = 0;
    for (const item of expense.split.items) {
      const s = shareAmong(item.amount, item.sharedBy, order, item.id);
      if (s.size > 0) {
        add(s);
        covered += item.amount;
      }
    }
    const rest = expense.split.rest.length > 0 ? expense.split.rest : [...owed.keys()];
    add(shareAmong(expense.amount - covered, rest, order, expense.id));
  }
  return owed;
}

/** Net position per member, in pence. Members with no activity are 0. */
export function netBalances(group: Pick<Group, 'members' | 'expenses' | 'settlements'>): Map<Id, number> {
  const order = new Map(group.members.map((m, i) => [m.id, i] as const));
  const net = new Map<Id, number>(group.members.map((m) => [m.id, 0]));
  const bump = (id: Id, v: number) => {
    if (net.has(id)) net.set(id, net.get(id)! + v);
  };

  for (const e of group.expenses) {
    if (!order.has(e.paidBy)) continue;
    const shares = expenseShares(e, order);
    // Only credit the payer with what was actually shared out, so nets always sum to zero.
    let shared = 0;
    shares.forEach((v, id) => {
      bump(id, -v);
      shared += v;
    });
    bump(e.paidBy, shared);
  }
  for (const s of group.settlements) applySettlement(net, s);
  return net;
}

function applySettlement(net: Map<Id, number>, s: Settlement) {
  if (!net.has(s.from) || !net.has(s.to)) return;
  net.set(s.from, net.get(s.from)! + s.amount);
  net.set(s.to, net.get(s.to)! - s.amount);
}

/**
 * Turn net balances into a short list of transfers that settles everyone.
 * Exact matches first (one transfer clears two people), then greedy
 * largest-debtor-to-largest-creditor. Never more than (people with a balance − 1) transfers.
 * Ties are broken by member order so the result is stable between devices.
 */
export function simplifyDebts(net: Map<Id, number>): Transfer[] {
  const order = new Map([...net.keys()].map((id, i) => [id, i] as const));
  const byOrder = (a: [Id, number], b: [Id, number]) => order.get(a[0])! - order.get(b[0])!;
  let debtors = [...net].filter(([, v]) => v < 0).map(([id, v]) => [id, -v] as [Id, number]).sort(byOrder);
  let creditors = [...net].filter(([, v]) => v > 0).sort(byOrder);
  const out: Transfer[] = [];

  // Pass 1: exact matches.
  for (const d of debtors) {
    const c = creditors.find((c) => c[1] === d[1] && c[1] > 0);
    if (c && d[1] > 0) {
      out.push({ from: d[0], to: c[0], amount: d[1] });
      c[1] = 0;
      d[1] = 0;
    }
  }
  debtors = debtors.filter((d) => d[1] > 0);
  creditors = creditors.filter((c) => c[1] > 0);

  // Pass 2: greedy, largest first.
  const desc = (a: [Id, number], b: [Id, number]) => b[1] - a[1] || byOrder(a, b);
  while (debtors.length && creditors.length) {
    debtors.sort(desc);
    creditors.sort(desc);
    const d = debtors[0]!;
    const c = creditors[0]!;
    const amount = Math.min(d[1], c[1]);
    out.push({ from: d[0], to: c[0], amount });
    d[1] -= amount;
    c[1] -= amount;
    if (d[1] === 0) debtors.shift();
    if (c[1] === 0) creditors.shift();
  }
  return out;
}
