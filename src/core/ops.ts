/**
 * Changes to a group, expressed as small operations.
 *
 * Edits are saved by re-applying pending operations on top of the latest
 * stored group, so every op must be safe to apply to a newer version than the
 * one it was made against. Adds are keyed by id (re-adding replaces), deletes
 * of something already gone do nothing.
 */
import { MAX_ACTIVITY, type Activity, type Expense, type Group, type Member, type Settlement } from './model';

export type Op =
  | { t: 'addMember'; member: Member }
  | { t: 'putExpense'; expense: Expense }
  /**
   * Change only some fields of a cost, so two people editing different fields
   * at once both keep their change. Does nothing if the cost has been deleted.
   * `'fx' in fields` with fx undefined removes the other-currency details.
   */
  | { t: 'patchExpense'; id: string; fields: ExpensePatch; at: number }
  | { t: 'deleteExpense'; id: string }
  | { t: 'putSettlement'; settlement: Settlement }
  | { t: 'deleteSettlement'; id: string }
  /** Mark a name as picked on a phone. Keeps the first time if already set. */
  | { t: 'claimMember'; id: string; at: number }
  | { t: 'log'; entry: Activity };

export type ExpensePatch = Partial<Pick<Expense, 'title' | 'amount' | 'paidBy' | 'split' | 'fx'>>;

const PATCH_KEYS = ['title', 'amount', 'paidBy', 'split', 'fx'] as const;

function patch(e: Expense, fields: ExpensePatch, at: number): Expense {
  const next: Expense = { ...e, updatedAt: at };
  for (const k of PATCH_KEYS) {
    if (!(k in fields)) continue;
    const v = fields[k];
    if (v === undefined) {
      // Only fx is optional on an expense; never blank a required field.
      if (k === 'fx') delete next.fx;
      continue;
    }
    (next as unknown as Record<string, unknown>)[k] = v;
  }
  return next;
}

function put<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const copy = [...list];
  copy[i] = item;
  return copy;
}

export function applyOp(g: Group, op: Op): Group {
  switch (op.t) {
    case 'addMember': {
      if (g.members.some((m) => m.id === op.member.id)) return g;
      return { ...g, members: [...g.members, op.member] };
    }
    case 'putExpense':
      return { ...g, expenses: put(g.expenses, op.expense) };
    case 'patchExpense': {
      const i = g.expenses.findIndex((e) => e.id === op.id);
      if (i === -1) return g;
      const expenses = [...g.expenses];
      expenses[i] = patch(expenses[i]!, op.fields, op.at);
      return { ...g, expenses };
    }
    case 'deleteExpense':
      return { ...g, expenses: g.expenses.filter((e) => e.id !== op.id) };
    case 'putSettlement':
      return { ...g, settlements: put(g.settlements, op.settlement) };
    case 'deleteSettlement':
      return { ...g, settlements: g.settlements.filter((s) => s.id !== op.id) };
    case 'claimMember':
      return {
        ...g,
        members: g.members.map((m) => (m.id === op.id && !m.joinedAt ? { ...m, joinedAt: op.at } : m)),
      };
    case 'log': {
      const log = put(g.activity ?? [], op.entry).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
      return { ...g, activity: log.length > MAX_ACTIVITY ? log.slice(-MAX_ACTIVITY) : log };
    }
  }
}

export const applyOps = (g: Group, ops: Op[]) => ops.reduce(applyOp, g);

/** Random id for members, expenses and settlements. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(9));
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_');
}
