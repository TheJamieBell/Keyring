// Reads the sources as raw strings through Vite, so it type-checks without Node types.
import { describe, expect, it } from 'vitest';
import common from './common.ts?raw';
import create from './create.ts?raw';
import { quietLinkLabel } from './common';

describe('Split shell (common.ts)', () => {
  it('has no fragment links: on group pages the fragment is the key', () => {
    // Any href starting with # would overwrite the key and be pushed into history by the router.
    expect(common).not.toMatch(/href\s*[:=]\s*['"`]#/);
    expect(common).not.toMatch(/['"`]#[A-Za-z]/);
  });

  it('makes the skip control a button that focuses the heading', () => {
    expect(common).toMatch(/h\('button', \{ class: 'skip', type: 'button'/);
    expect(common).toContain("document.querySelector<HTMLElement>('main h1, h1')");
  });

  it('lists the footer links in the agreed order', () => {
    const order = ["'Split'", "'QR codes'", "'Wi-Fi QR codes'", "'Guides'", "'How privacy works'", "'Feedback'", "'Source code'"];
    const foot = common.slice(common.indexOf('export function footer'));
    const at = order.map((l) => foot.indexOf(l));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(foot).toContain("'Start your own group'");
  });

  it('labels the quiet header link by how many groups this device remembers', () => {
    expect(quietLinkLabel(0)).toBe('Split');
    expect(quietLinkLabel(1)).toBe('Split');
    expect(quietLinkLabel(2)).toBe('Your groups');
  });

  it('puts only the fixed title into document.title on message screens', () => {
    expect(common).toContain('document.title = `${title} · Keyring Split`');
  });
});

describe('create form (create.ts)', () => {
  it('has no fragment links either', () => {
    expect(create).not.toMatch(/href\s*[:=]\s*['"`]#/);
  });

  it('replaces the /split history entry when the group is sealed', () => {
    expect(create).toMatch(/go\(`\/g\/\$\{session\.id\}#\$\{session\.key\}`, [^)]*\{ replace: true \}\)/);
  });

  it('never reads the referrer', () => {
    expect(create).not.toMatch(/document\.referrer/);
  });
});
