import { describe, expect, it } from 'vitest';
import { activityLog, activityText, breakdown, costView, timeAgo } from './insights';
import { applyOps } from './ops';
import { MAX_ACTIVITY, SCHEMA_VERSION, type Group } from './model';

const g: Group = {
  schema: SCHEMA_VERSION, name: 'Lisbon', emoji: '🌞', colour: 'sun', currency: 'GBP', createdAt: 0,
  members: [{ id: 's', name: 'Sam' }, { id: 'p', name: 'Priya' }, { id: 'j', name: 'Jo' }],
  expenses: [
    { id: 'e1', title: 'Dinner', amount: 4800, paidBy: 's', split: { kind: 'equal', among: ['s', 'p', 'j'] }, createdAt: 10, createdBy: 's', updatedAt: 10 },
    { id: 'e2', title: 'Taxi', amount: 3000, paidBy: 'p', split: { kind: 'equal', among: ['p', 'j'] }, createdAt: 20, createdBy: 'p', updatedAt: 20 },
  ],
  settlements: [{ id: 'x', from: 'j', to: 's', amount: 1000, createdAt: 30, createdBy: 's' }],
};

describe('breakdown', () => {
  it('explains a balance from paid, share and payments', () => {
    const b = breakdown(g, 'j');
    expect(b).toMatchObject({ paid: 0, share: 1600 + 1500, sent: 1000, received: 0, net: -2100 });
    expect(b.lines.map((l) => l.expense.title)).toEqual(['Dinner', 'Taxi']);
    const s = breakdown(g, 's');
    expect(s).toMatchObject({ paid: 4800, share: 1600, received: 1000, net: 2200 });
  });
});

describe('costView', () => {
  it('marks the payer and who is square overall', () => {
    const v = costView(g, g.expenses[1]!);
    expect(v.people.map((p) => [p.id, p.share, p.status])).toEqual([['p', 1500, 'paid-bill'], ['j', 1500, 'owes']]);
    expect(v.settled).toBe(false);
  });
  it('is settled once everyone involved is square', () => {
    const square = { ...g, settlements: [...g.settlements, { id: 'y', from: 'j', to: 's', amount: 2100, createdAt: 40, createdBy: 'j' }, { id: 'z', from: 'p', to: 's', amount: 100, createdAt: 41, createdBy: 'p' }] };
    expect(costView(square, g.expenses[0]!).settled).toBe(true);
  });
});

describe('coverage', () => {
  it('a new cost does not reopen costs that were already paid off', () => {
    // Everyone squares up, then Sam adds a taxi for everyone.
    const square = { ...g, settlements: [...g.settlements, { id: 'y', from: 'j', to: 's', amount: 2100, createdAt: 40, createdBy: 'j' }, { id: 'z', from: 'p', to: 's', amount: 100, createdAt: 41, createdBy: 'p' }] };
    const later = { ...square, expenses: [...square.expenses, { id: 'e3', title: 'Late taxi', amount: 900, paidBy: 's', split: { kind: 'equal' as const, among: ['s', 'p', 'j'] }, createdAt: 50, createdBy: 's', updatedAt: 50 }] };
    expect(costView(later, later.expenses[0]!).settled).toBe(true);
    expect(costView(later, later.expenses[1]!).settled).toBe(true);
    const taxi = costView(later, later.expenses[2]!);
    expect(taxi.settled).toBe(false);
    expect(taxi.people.filter((p) => p.status === 'owes').map((p) => p.id)).toEqual(['p', 'j']);
  });

  it('a partial repayment covers the oldest share first', () => {
    // Jo owes 1600 (dinner) + 1500 (taxi); he has sent 1000. Then sends 600 more: dinner covered, taxi not.
    const more = { ...g, settlements: [...g.settlements, { id: 'y', from: 'j', to: 's', amount: 600, createdAt: 40, createdBy: 'j' }] };
    const dinner = costView(more, g.expenses[0]!);
    expect(dinner.people.find((p) => p.id === 'j')!.status).toBe('settled');
    expect(costView(more, g.expenses[1]!).people.find((p) => p.id === 'j')!.status).toBe('owes');
  });
});

describe('activity', () => {
  it('reads as sentences, with "you" for the viewer', () => {
    expect(activityText(g, { id: '1', at: 1, by: 'p', t: 'cost-added', cost: 'e2', title: 'Taxi', amount: 3000 }, 's')).toBe('Priya added Taxi, £30');
    expect(activityText(g, { id: '2', at: 2, by: 's', t: 'paid', from: 'j', to: 's', amount: 1000 }, 's')).toBe('Jo paid you £10');
    expect(activityText(g, { id: '3', at: 3, by: 's', t: 'paid', from: 'j', to: 'p', amount: 500 }, 's')).toBe('You recorded Jo paying Priya £5');
  });
  it('rebuilds a log for older groups, newest first', () => {
    expect(activityLog(g).map((a) => a.t)).toEqual(['paid', 'cost-added', 'cost-added']);
  });
  it('log entries are idempotent and bounded', () => {
    const entry = { id: 'a', at: 5, by: 's', t: 'created' as const };
    const once = applyOps(g, [{ t: 'log', entry }]);
    expect(applyOps(once, [{ t: 'log', entry }]).activity).toHaveLength(1);
    const many = applyOps(g, Array.from({ length: MAX_ACTIVITY + 20 }, (_, i) => ({ t: 'log' as const, entry: { ...entry, id: `e${i}`, at: i } })));
    expect(many.activity).toHaveLength(MAX_ACTIVITY);
    expect(many.activity![0]!.at).toBe(20);
  });
  it('claiming a name keeps the first time', () => {
    const a = applyOps(g, [{ t: 'claimMember', id: 'p', at: 100 }, { t: 'claimMember', id: 'p', at: 200 }]);
    expect(a.members.find((m) => m.id === 'p')!.joinedAt).toBe(100);
  });
  it('formats times', () => {
    expect(timeAgo(1000, 1000 + 30_000)).toBe('just now');
    expect(timeAgo(0, 5 * 60_000)).toBe('5 min ago');
  });
});
