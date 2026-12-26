// Reads the files as raw strings through Vite, so it type-checks without Node types.
import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';
import manifest from '../../public/site.webmanifest?raw';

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

describe('web app manifest', () => {
  it('makes no "Nothing left behind" claim', () => {
    expect(manifest).not.toContain('Nothing left behind');
  });
});
