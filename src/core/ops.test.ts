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

  describe('patchExpense', () => {
    const withX = applyOps(base, [{ t: 'putExpense', expense: e('x', 100) }]);

    it('does nothing to a cost that has been deleted', () => {
      const gone = applyOps(withX, [{ t: 'deleteExpense', id: 'x' }]);
      const after = applyOps(gone, [{ t: 'patchExpense', id: 'x', fields: { amount: 999 }, at: 5 }]);
      expect(after.expenses).toEqual([]);
      expect(after).toBe(gone);
    });

    it('is idempotent', () => {
      const op: Op = { t: 'patchExpense', id: 'x', fields: { amount: 250, title: 'Taxi' }, at: 7 };
      const once = applyOps(withX, [op]);
      expect(applyOps(once, [op])).toEqual(once);
      expect(once.expenses[0]).toMatchObject({ amount: 250, title: 'Taxi', updatedAt: 7 });
    });

    it('keeps both an amount edit and a title edit made against the same version, in either order', () => {
      const amount: Op = { t: 'patchExpense', id: 'x', fields: { amount: 420 }, at: 10 };
      const title: Op = { t: 'patchExpense', id: 'x', fields: { title: 'Dinner' }, at: 11 };
      for (const order of [[amount, title], [title, amount]]) {
        const g = applyOps(withX, order);
        expect(g.expenses[0]).toMatchObject({ id: 'x', amount: 420, title: 'Dinner', paidBy: 'a' });
      }
    });

    it('over a newer full save, keeps the newer fields it does not touch', () => {
      const newer: Expense = { ...e('x', 100), title: 'Hotel', paidBy: 'b', split: { kind: 'equal', among: ['b'] }, updatedAt: 20 };
      const g = applyOps(withX, [{ t: 'putExpense', expense: newer }, { t: 'patchExpense', id: 'x', fields: { amount: 555 }, at: 15 }]);
      expect(g.expenses[0]).toMatchObject({ amount: 555, title: 'Hotel', paidBy: 'b', split: { kind: 'equal', among: ['b'] } });
    });

    it('moves amount and fx together, and can clear fx', () => {
      const fx = { currency: 'EUR', amount: 1000, rate: 0.85, source: 'ecb' as const, date: '2026-12-01' };
      const a = applyOps(withX, [{ t: 'patchExpense', id: 'x', fields: { amount: 850, fx }, at: 1 }]);
      expect(a.expenses[0]).toMatchObject({ amount: 850, fx });
      const b = applyOps(a, [{ t: 'patchExpense', id: 'x', fields: { amount: 900, fx: undefined }, at: 2 }]);
      expect(b.expenses[0]!.amount).toBe(900);
      expect('fx' in b.expenses[0]!).toBe(false);
    });
  });
});
