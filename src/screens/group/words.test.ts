import { describe, expect, it } from 'vitest';
import { changesFrom, offlineLine, seeAllLabel, settledLine } from './words';

describe('settledLine', () => {
  it('one cost', () => expect(settledLine(1)).toBe('That cost is settled.'));
  it('two costs', () => expect(settledLine(2)).toBe('All 2 costs are settled.'));
});

describe('seeAllLabel', () => {
  it('one cost, settled', () => expect(seeAllLabel(1, 1)).toBe('See the settled cost'));
  it('two costs, both settled', () => expect(seeAllLabel(2, 2)).toBe('See all 2 costs'));
  it('a mix', () => expect(seeAllLabel(7, 3)).toBe('See all 7 costs (3 settled)'));
  it('none settled', () => expect(seeAllLabel(6, 0)).toBe('See all 6 costs'));
});

describe('offlineLine', () => {
  it('nothing waiting', () => expect(offlineLine(0)).toBe('Offline'));
  it('one change', () => expect(offlineLine(1)).toBe('Offline · 1 change waiting'));
  it('several', () => expect(offlineLine(3)).toBe('Offline · 3 changes waiting'));
});

describe('changesFrom', () => {
  it('one person', () => expect(changesFrom(2, ['Ben'])).toBe('2 changes from Ben'));
  it('two people', () => expect(changesFrom(3, ['Ben', 'Priya'])).toBe('3 changes from Ben and Priya'));
  it('more people', () => expect(changesFrom(5, ['Ben', 'Priya', 'Jo'])).toBe('5 changes from Ben, Priya and others'));
});
