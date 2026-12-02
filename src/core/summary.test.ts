import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, type Group } from './model';
import { changesSince, wrapUpText } from './summary';

const g: Group = {
  schema: SCHEMA_VERSION, name: 'Lisbon', emoji: '🌞', colour: 'sun', currency: 'GBP', createdAt: 0,
  members: [{ id: 's', name: 'Sam' }, { id: 'p', name: 'Priya' }, { id: 'j', name: 'Jo' }],
  expenses: [
    { id: 'e1', title: 'Dinner', amount: 4800, paidBy: 's', split: { kind: 'equal', among: ['s', 'p', 'j'] }, createdAt: 10, createdBy: 's', updatedAt: 10 },
    { id: 'e2', title: 'Taxi', amount: 3000, paidBy: 'p', split: { kind: 'equal', among: ['p', 'j'] }, createdAt: 20, createdBy: 'p', updatedAt: 20 },
  ],
  settlements: [{ id: 'x', from: 'j', to: 's', amount: 1000, createdAt: 30, createdBy: 'j' }],
};

describe('wrapUpText', () => {
  it('lists the transfers and total', () => {
    expect(wrapUpText(g)).toBe(
      ['🌞 Lisbon', 'Total spent: £78', '', "2 transfers and we're done:", 'Jo → Sam: £21', 'Priya → Sam: £1', '', 'Split with Keyring, free and no sign-up: keyring.site/split'].join('\n'),
    );
  });
  it('says all square when nothing is owed', () => {
    expect(wrapUpText({ ...g, expenses: [], settlements: [] })).toContain('All square! Nobody owes anybody.');
  });
});

describe('changesSince', () => {
  it('shows other people’s changes, newest first', () => {
    expect(changesSince(g, 5, 's').map((i) => i.text)).toEqual(['Jo paid Sam £10', 'Priya added Taxi, £30']);
  });
  it('is empty when nothing is new', () => {
    expect(changesSince(g, 100, 's')).toEqual([]);
  });
});
