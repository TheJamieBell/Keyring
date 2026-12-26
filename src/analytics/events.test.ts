import { describe, expect, it } from 'vitest';
import { groupSizeBucket, isEvent, openAgeBucket, PAGES } from './events';
import GUIDES from '../../scripts/guides.json';
import GUIDE_SLUGS from '../content/guide-slugs.json';

describe('event allowlist', () => {
  it('accepts known events and variants only', () => {
    expect(isEvent('cost_added_quick')).toBe(true);
    expect(isEvent('tool_want:pdf')).toBe(true);
    expect(isEvent('tool_want:split')).toBe(false); // live tools aren't "wanted"
    expect(isEvent('tool_open:split')).toBe(true);
    expect(isEvent('group_size:7-10')).toBe(true);
    expect(isEvent('hello')).toBe(false);
    expect(isEvent('cost_added_quick ')).toBe(false);
    expect(isEvent(42)).toBe(false);
  });
  it('buckets', () => {
    expect([2, 3, 4, 6, 7, 10, 11, 15, 16, 40].map(groupSizeBucket)).toEqual([
      'group_size:2-3', 'group_size:2-3', 'group_size:4-6', 'group_size:4-6', 'group_size:7-10', 'group_size:7-10',
      'group_size:11-15', 'group_size:11-15', 'group_size:16+', 'group_size:16+',
    ]);
    const day = 86_400_000;
    expect(openAgeBucket(0, 3600_000)).toBe('open_age:today');
    expect(openAgeBucket(0, 3 * day)).toBe('open_age:1-7d');
    expect(openAgeBucket(0, 20 * day)).toBe('open_age:8-30d');
  });
  it('has a guide_view name and a landing page for every guide in guides.json', () => {
    expect(GUIDE_SLUGS).toEqual(GUIDES.map((g) => g.slug));
    for (const g of GUIDES) {
      expect(isEvent(`guide_view:${g.slug}`)).toBe(true);
      expect(PAGES[g.slug]).toBe(`/guides/${g.slug}`);
    }
    expect(isEvent('guide_view:not-a-guide')).toBe(false);
  });
});
