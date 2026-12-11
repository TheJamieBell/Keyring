import { describe, expect, it } from 'vitest';
import { change, dayList, months, peaks, period, rolling7, share, weekStart, weeks } from './periods';

const NOW = new Date('2026-12-11T15:30:00Z'); // a Friday afternoon, UTC

describe('reporting periods', () => {
  it('"last N days" are complete days ending yesterday, compared with the N before', () => {
    const p = period('d7', NOW, '2026-12-01');
    expect([p.from, p.to, p.prevFrom, p.prevTo]).toEqual(['2026-12-04', '2026-12-10', '2026-11-27', '2026-12-03']);
    expect(p.partial).toBe(false);
    expect(dayList(p.from, p.to)).toHaveLength(7);
    expect(dayList(p.prevFrom!, p.prevTo!)).toHaveLength(7);
    const p30 = period('d30', NOW, '2026-01-01');
    expect([p30.from, p30.to, p30.prevTo]).toEqual(['2026-11-11', '2026-12-10', '2026-11-10']);
  });

  it('today is partial and labelled; yesterday compares with the day before', () => {
    const t = period('today', NOW, '2026-12-01');
    expect([t.from, t.to, t.prevFrom, t.partial]).toEqual(['2026-12-11', '2026-12-11', '2026-12-10', true]);
    const y = period('yesterday', NOW, '2026-12-01');
    expect([y.from, y.prevFrom, y.partial]).toEqual(['2026-12-10', '2026-12-09', false]);
  });

  it('uses UTC days, so 23:30 in London summer time is already the next UTC day only after midnight UTC', () => {
    // 00:30 on 1 July in London (BST) is 23:30 on 30 June UTC.
    expect(period('today', new Date('2026-06-30T23:30:00Z'), '2026-01-01').from).toBe('2026-06-30');
    expect(period('today', new Date('2026-07-01T00:00:00Z'), '2026-01-01').from).toBe('2026-07-01');
  });

  it('says how much of a period was measured', () => {
    const p = period('d14', NOW, '2026-12-04');
    expect(p.coverage).toBeCloseTo(7 / 14);
    expect(p.prevCoverage).toBe(0);
    expect(period('d7', NOW, '2026-12-01').coverage).toBe(1);
  });

  it('marks the rolling 24 hours as unavailable rather than faking it with calendar days', () => {
    expect(period('last24h', NOW, '2026-12-01').unavailable).toMatch(/daily totals/);
  });

  it('"since counting began" starts at the first stored day and has nothing to compare with', () => {
    const a = period('all', NOW, '2026-12-02');
    expect([a.from, a.to, a.prevFrom]).toEqual(['2026-12-02', '2026-12-11', null]);
  });
});

describe('changes and shares', () => {
  it('gives absolute and percentage change', () => {
    expect(change(15, 10)).toMatchObject({ abs: 5, pct: 50, text: '+5 (+50%)' });
    expect(change(5, 10)).toMatchObject({ abs: -5, pct: -50, text: '−5 (−50%)' });
    expect(change(10, 10).text).toBe('No change');
    expect(change(11, 10).text).toBe('+1 (+10%)');
    expect(change(103, 100).text).toBe('+3 (+3.0%)');
  });
  it('never shows a percentage from zero', () => {
    expect(change(4, 0)).toMatchObject({ abs: 4, pct: null, text: '+4 (none before)' });
    expect(change(0, 0)).toMatchObject({ pct: null, text: 'No change' });
    expect(change(3, null)).toMatchObject({ abs: null, pct: null, text: 'No earlier period' });
  });
  it('shares guard against a zero whole', () => {
    expect(share(1, 4)).toBe('25%');
    expect(share(3, 0)).toBe('–');
  });
});

describe('weeks, months, averages and peaks', () => {
  const counts: Record<string, number> = { '2026-12-01': 2, '2026-12-02': 5, '2026-12-07': 1, '2026-12-08': 9, '2026-12-11': 3 };
  const v = (d: string) => counts[d] ?? 0;

  it('weeks run Monday to Sunday, flag partial weeks, and add up to the total', () => {
    expect(weekStart('2026-12-11')).toBe('2026-12-07');
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    const w = weeks(v, '2026-12-01', '2026-12-11');
    expect(w.map((x) => [x.start, x.total, x.partial])).toEqual([['2026-11-30', 7, true], ['2026-12-07', 13, true]]);
    expect(w.reduce((a, x) => a + x.total, 0)).toBe(20);
  });

  it('months flag partial months', () => {
    const m = months(v, '2026-11-20', '2026-12-11');
    expect(m.map((x) => [x.label, x.total, x.partial, x.measuredDays])).toEqual([['2026-11', 0, true, 11], ['2026-12', 20, true, 11]]);
  });

  it('rolling 7-day average needs seven days', () => {
    const r = rolling7([7, 7, 7, 7, 7, 7, 14]);
    expect(r.slice(0, 6).every((x) => x === null)).toBe(true);
    expect(r[6]).toBe(8);
  });

  it('highest day, and highest complete week only', () => {
    const pk = peaks(v, '2026-11-23', '2026-12-11');
    expect(pk.bestDay).toEqual({ day: '2026-12-08', n: 9 });
    // The week of 7 Dec isn't complete yet, so the best complete week is w/c 30 Nov.
    expect(pk.bestWeek?.start).toBe('2026-11-30');
  });
});
