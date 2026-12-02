import { describe, expect, it } from 'vitest';
import { applyOps, type Op } from './ops';
import { SCHEMA_VERSION, type Expense, type Group } from './model';

const base: Group = {
  schema: SCHEMA_VERSION, name: 'Trip', emoji: '🌞', colour: 'sun', currency: 'GBP', createdAt: 0,
  members: [{ id: 'a', name: 'Sam' }, { id: 'b', name: 'Priya' }], expenses: [], settlements: [],
};
const e = (id: string, amount: number): Expense => ({
  id, title: 'x', amount, paidBy: 'a', split: { kind: 'equal', among: ['a', 'b'] }, createdAt: 0, createdBy: 'a', updatedAt: 0,
});

describe('ops', () => {
  it('re-applying the same ops is harmless', () => {
    const ops: Op[] = [{ t: 'putExpense', expense: e('x', 100) }, { t: 'addMember', member: { id: 'c', name: 'Jo' } }];
    const once = applyOps(base, ops);
    expect(applyOps(once, ops)).toEqual(once);
  });

  it('edits replace by id and keep order', () => {
    const g = applyOps(base, [{ t: 'putExpense', expense: e('x', 100) }, { t: 'putExpense', expense: e('y', 5) }, { t: 'putExpense', expense: e('x', 200) }]);
    expect(g.expenses.map((x) => [x.id, x.amount])).toEqual([['x', 200], ['y', 5]]);
  });

  it('pending ops land on top of someone else’s newer save', () => {
    const theirs = applyOps(base, [{ t: 'putExpense', expense: e('theirs', 300) }]);
    const mine = applyOps(theirs, [{ t: 'putExpense', expense: e('mine', 100) }, { t: 'deleteExpense', id: 'gone' }]);
    expect(mine.expenses.map((x) => x.id)).toEqual(['theirs', 'mine']);
  });

  it('does not mutate its input', () => {
    const copy = structuredClone(base);
    applyOps(base, [{ t: 'putExpense', expense: e('x', 1) }, { t: 'addMember', member: { id: 'z', name: 'Z' } }]);
    expect(base).toEqual(copy);
  });
});
