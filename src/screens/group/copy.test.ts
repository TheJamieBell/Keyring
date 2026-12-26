import { describe, expect, it } from 'vitest';

/** The source text of every file under src/screens and src/ui (tests excluded). */
const raw = {
  ...import.meta.glob('../**/*.{ts,css}', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('../../ui/**/*.{ts,css}', { query: '?raw', import: 'default', eager: true }),
} as Record<string, string>;
const files = Object.entries(raw).filter(([path]) => !path.endsWith('.test.ts'));

describe('copy rules', () => {
  it('finds the source files of both folders', () => {
    expect(files.some(([p]) => p === './sheets.ts')).toBe(true);
    expect(files.some(([p]) => p === '../../ui/sheet.ts')).toBe(true);
    expect(files.some(([p]) => p === '../create.ts')).toBe(true);
  });

  it.each(files)('%s makes no banned claim', (_path, text) => {
    // Not true: anyone with the link can open a group, and the browser keeps a little.
    expect(text).not.toMatch(/nothing left behind/i);
    expect(text).not.toMatch(/only people you invite/i);
    // A share sheet can't tell us a message was sent, so no toast may say so.
    expect(text).not.toMatch(/toast\(\s*['"`]Sent\b/);
  });

  it('the share copy says who can join', () => {
    const sheets = files.find(([p]) => p === './sheets.ts')![1];
    expect(sheets).toContain('Anyone with the link can join');
  });
});
