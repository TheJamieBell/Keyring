import { describe, expect, it } from 'vitest';
import { CATEGORIES, TOOLS, isNew, matchesSearch, sortTools, type Tool } from './tools';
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

  it('puts new tools first, then live, then coming soon, keeping registry order within each', () => {
    const t = (id: string, status: Tool['status'], newUntil?: string) =>
      ({ id, status, newUntil, href: status === 'live' ? '/' + id : undefined }) as Tool;
    const list = [t('a', 'coming-soon'), t('b', 'live'), t('c', 'coming-soon'), t('d', 'live', '2027-01-31'), t('e', 'live')];
    expect(sortTools(list, new Date('2027-01-31T12:00:00Z')).map((x) => x.id)).toEqual(['d', 'b', 'e', 'a', 'c']);
    expect(sortTools(list, new Date('2027-02-01T12:00:00Z')).map((x) => x.id)).toEqual(['b', 'd', 'e', 'a', 'c']);
  });

  it('only live tools can be new', () => {
    for (const x of TOOLS) if (x.newUntil) expect(x.status).toBe('live');
    expect(isNew({ status: 'coming-soon', newUntil: '2099-01-01' } as Tool)).toBe(false);
  });
});
