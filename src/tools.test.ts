import { describe, expect, it } from 'vitest';
import { CATEGORIES, TOOLS, matchesSearch } from './tools';
import { ICONS } from './home/icons';

const find = (q: string) => TOOLS.filter((t) => matchesSearch(t, q)).map((t) => t.id);

describe('tool registry', () => {
  it('has unique ids, known categories and icons, and hrefs only on live tools', () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
    for (const t of TOOLS) {
      expect(CATEGORIES).toContain(t.category);
      expect(ICONS[t.icon], t.icon).toBeTruthy();
      expect(Boolean(t.href)).toBe(t.status === 'live');
    }
  });

  it('search matches names, descriptions and keywords', () => {
    expect(find('merge PDF')).toEqual(['pdf']);
    expect(find('heic')).toEqual(['image']);
    expect(find('BLUR')).toEqual(['photo-privacy']);
    expect(find('flatmates')).toEqual(['split']);
    expect(find('')).toHaveLength(TOOLS.length);
    expect(find('spaceship')).toEqual([]);
  });
});
