// Reads the files as raw strings through Vite, so it type-checks without Node types.
import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';
import manifest from '../../public/site.webmanifest?raw';
import { deviceGroupsLabel } from './device-groups';

describe('homepage (index.html)', () => {
  it('makes no banned or loose privacy claims anywhere, head and share card included', () => {
    expect(html).not.toMatch(/No trace|No tracking|Nothing left behind/i);
  });

  it('keeps the shared footer note word for word', () => {
    expect(html).toContain('No accounts, no ads, no cookies. We count anonymous totals only.');
  });

  it('has the markers the guides build script fills in', () => {
    expect(html).toContain('<!--HOME-GUIDES-->');
    expect(html).toContain('<!--/HOME-GUIDES-->');
    expect(html.indexOf('<!--HOME-GUIDES-->')).toBeLessThan(html.indexOf('<!--/HOME-GUIDES-->'));
  });

  it('gives every tool tag a primary button', () => {
    const tags = [...html.matchAll(/<a class="tag"[\s\S]*?<\/a>\s*(?=<a class="tag"|<\/div>)/g)].map((m) => m[0]);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toContain('btn btn--primary');
  });

  it('still answers "Do you track me?" honestly', () => {
    const faq = html.slice(html.indexOf('id="faq"'));
    expect(faq).toContain('Not as a person.');
  });

  it('keeps the section ids other pages link to', () => {
    for (const id of ['tools', 'how', 'promise', 'faq']) expect(html).toContain(`id="${id}"`);
  });
});

describe('homepage header, footer and example', () => {
  const nav = /<nav class="nav" aria-label="Main">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';

  it('has Split, QR codes, Guides and Privacy in the nav, with nothing marked current', () => {
    expect([...nav.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['/split', 'Split'],
      ['/qr', 'QR codes'],
      ['/guides', 'Guides'],
      ['/privacy', 'Privacy'],
    ]);
    expect(html).not.toContain('aria-current');
  });

  it('has the shared footer links, with "How privacy works" and Wi-Fi QR codes', () => {
    const foot = /<ul class="foot-links">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '';
    expect([...foot.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1])).toEqual([
      'Split', 'QR codes', 'Wi-Fi QR codes', 'Guides', 'How privacy works', 'Feedback', 'Source code',
    ]);
  });

  it('labels the Split sticker as an example, with one payment and no total', () => {
    const demo = /<div class="demo-balance">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '';
    expect(demo).toContain('<span class="demo-balance__group">Example</span>');
    expect(demo).toContain('<span class="demo-balance__label">Priya pays you</span>');
    expect(demo).toContain('<span class="demo-balance__sum">£45.00</span>');
    expect(html).not.toMatch(/You[’']re owed £90\.00/);
    expect(html).not.toContain('demo-balance__row');
  });

  it('has a slot under the Split tag for the saved-groups link, outside the tag itself', () => {
    expect(html).toMatch(/<div class="tag-slot" id="split-slot">\s*<a class="tag" href="\/split"[\s\S]*?<\/a>\s*<\/div>/);
  });

  it('keeps banned claims out', () => {
    expect(html).not.toMatch(/nothing left behind/i);
    expect(html).not.toMatch(/only people you invite/i);
  });
});

describe('saved-groups link label', () => {
  it('says nothing when there are no saved groups', () => {
    expect(deviceGroupsLabel(0)).toBeNull();
    expect(deviceGroupsLabel(-1)).toBeNull();
    expect(deviceGroupsLabel(Number.NaN)).toBeNull();
  });
  it('uses the singular for one group and a count for more', () => {
    expect(deviceGroupsLabel(1)).toBe('Your group on this device');
    expect(deviceGroupsLabel(2)).toBe('Your groups on this device (2)');
    expect(deviceGroupsLabel(12)).toBe('Your groups on this device (12)');
  });
});

describe('web app manifest', () => {
  it('makes no "Nothing left behind" claim', () => {
    expect(manifest).not.toContain('Nothing left behind');
  });
});
