import { describe, expect, it } from 'vitest';
import { expenseShares, netBalances, simplifyDebts } from './balances';
import type { Expense, Group, Settlement } from './model';
import { splitEvenly } from './money';

const members = ['sam', 'priya', 'jo', 'alex'].map((id) => ({ id, name: id }));
const order = new Map(members.map((m, i) => [m.id, i] as const));
const all = members.map((m) => m.id);

let n = 0;
function exp(paidBy: string, amount: number, among = all, id = `e${n++}`): Expense {
  return { id, title: 't', amount, paidBy, split: { kind: 'equal', among }, createdAt: 0, createdBy: paidBy, updatedAt: 0 };
}
function settle(from: string, to: string, amount: number): Settlement {
  return { id: `s${n++}`, from, to, amount, createdAt: 0, createdBy: from };
}
function group(expenses: Expense[], settlements: Settlement[] = []): Pick<Group, 'members' | 'expenses' | 'settlements'> {
  return { members, expenses, settlements };
}
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

describe('splitEvenly', () => {
  it('splits exactly with leftover pennies at the front', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(splitEvenly(2, 3)).toEqual([1, 1, 0]);
    expect(splitEvenly(0, 3)).toEqual([0, 0, 0]);
    expect(splitEvenly(-100, 3)).toEqual([-34, -33, -33]);
  });
  it('always adds back to the total', () => {
    for (let total = 0; total < 500; total += 7) {
      for (let k = 1; k <= 15; k++) expect(splitEvenly(total, k).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('expenseShares', () => {
  it('equal split adds up to the penny', () => {
    const s = expenseShares(exp('sam', 1000, ['sam', 'priya', 'jo']), order);
    expect(sum(s)).toBe(1000);
    expect([...s.values()].sort()).toEqual([333, 333, 334]);
  });

  it('ignores unknown and duplicate members', () => {
    const s = expenseShares(exp('sam', 900, ['sam', 'ghost', 'sam', 'jo']), order);
    expect([...s.entries()].sort()).toEqual([['jo', 450], ['sam', 450]]);
  });

  it('itemised split shares items and spreads the remainder', () => {
    const e: Expense = {
      ...exp('sam', 5000),
      split: {
        kind: 'items',
        items: [
          { id: 'i1', label: 'steak', amount: 2400, sharedBy: ['sam'] },
          { id: 'i2', label: 'wine', amount: 1800, sharedBy: ['priya', 'jo'] },
        ],
        rest: ['sam', 'priya', 'jo', 'alex'],
      },
    };
    const s = expenseShares(e, order);
    expect(sum(s)).toBe(5000);
    expect(s.get('sam')).toBe(2400 + 200);
    expect(s.get('priya')).toBe(900 + 200);
    expect(s.get('alex')).toBe(200);
  });
});

describe('netBalances', () => {
  it('payer is owed the others’ shares', () => {
    const net = netBalances(group([exp('sam', 4000)]));
    expect(net.get('sam')).toBe(3000);
    expect(net.get('priya')).toBe(-1000);
    expect(sum(net)).toBe(0);
  });

  it('settlements move balances towards zero', () => {
    const net = netBalances(group([exp('sam', 4000)], [settle('priya', 'sam', 1000)]));
    expect(net.get('priya')).toBe(0);
    expect(net.get('sam')).toBe(2000);
  });

  it('always sums to exactly zero, even with awkward amounts', () => {
    const es = [exp('sam', 1001), exp('priya', 333, ['priya', 'jo', 'alex']), exp('jo', 7, ['sam', 'alex', 'priya']), exp('alex', 99999)];
    expect(sum(netBalances(group(es)))).toBe(0);
  });

  it('skips expenses from removed payers rather than breaking', () => {
    const net = netBalances(group([exp('ghost', 1000)]));
    expect(sum(net)).toBe(0);
    expect(net.get('sam')).toBe(0);
  });
});

describe('simplifyDebts', () => {
  it('settles everyone in at most n-1 transfers', () => {
    const net = netBalances(group([exp('sam', 1234), exp('priya', 5678, ['jo', 'alex']), exp('alex', 999)]));
    const ts = simplifyDebts(net);
    const after = new Map(net);
    for (const t of ts) {
      after.set(t.from, after.get(t.from)! + t.amount);
      after.set(t.to, after.get(t.to)! - t.amount);
      expect(t.amount).toBeGreaterThan(0);
    }
    expect([...after.values()].every((v) => v === 0)).toBe(true);
    expect(ts.length).toBeLessThanOrEqual(3);
  });

  it('prefers exact matches', () => {
    const net = new Map([['a', -500], ['b', -300], ['c', 300], ['d', 500]]);
    expect(simplifyDebts(net)).toEqual([
      { from: 'a', to: 'd', amount: 500 },
      { from: 'b', to: 'c', amount: 300 },
    ]);
  });

  it('returns nothing when all square', () => {
    expect(simplifyDebts(new Map([['a', 0], ['b', 0]]))).toEqual([]);
  });

  it('handles a big group of 15 to the penny', () => {
    const big = Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, name: `m${i}` }));
    const ids = big.map((m) => m.id);
    const es = ids.map((id, i) => exp(id, 1000 + i * 137, ids.filter((_, j) => j !== (i + 3) % 15)));
    const net = netBalances({ members: big, expenses: es, settlements: [] });
    expect(sum(net)).toBe(0);
    const ts = simplifyDebts(net);
    expect(ts.length).toBeLessThanOrEqual(14);
    const total = ts.reduce((a, t) => a + t.amount, 0);
    const owed = [...net.values()].filter((v) => v > 0).reduce((a, b) => a + b, 0);
    expect(total).toBe(owed);
  });
});

describe('everyone-except splits', () => {
  const late = { id: 'dan', name: 'Dan' };
  const everyoneBut = (amount: number, except: string[], id = `x${n++}`): Expense => ({
    ...exp('sam', amount, all, id),
    split: { kind: 'equal', among: all.filter((m) => !except.includes(m)), everyoneExcept: except },
  });

  it('includes someone who joined after the cost was added', () => {
    const net = netBalances({ members: [...members, late], expenses: [everyoneBut(5000, [])], settlements: [] });
    expect(net.get('dan')).toBe(-1000);
    expect(net.get('sam')).toBe(4000);
    expect(sum(net)).toBe(0);
  });

  it('keeps the named exclusions out', () => {
    const net = netBalances({ members: [...members, late], expenses: [everyoneBut(4000, ['jo'])], settlements: [] });
    expect(net.get('jo')).toBe(0);
    expect(net.get('dan')).toBe(-1000);
  });

  it('a fixed list stays fixed when someone joins', () => {
    const net = netBalances({ members: [...members, late], expenses: [exp('sam', 4000, ['sam', 'priya'])], settlements: [] });
    expect(net.get('dan')).toBe(0);
    expect(net.get('priya')).toBe(-2000);
  });
});
