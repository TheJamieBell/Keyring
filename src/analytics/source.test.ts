import { describe, expect, it, vi } from 'vitest';

// The tracker needs a browser; only the parsing is tested here.
vi.mock('./track', () => ({ track: () => {} }));
import { sourceOf } from './source';
import { isEvent, SOURCES } from './events';

describe('tagged links', () => {
  it('reads utm_source, from or ref, and maps aliases', () => {
    expect(sourceOf('?utm_source=email&utm_campaign=qr-launch')).toBe('email');
    expect(sourceOf('?utm_source=Reddit')).toBe('reddit');
    expect(sourceOf('?from=hackernews')).toBe('hn');
    expect(sourceOf('?ref=twitter')).toBe('x');
    expect(sourceOf('?utm_source=newsletter')).toBe('email');
  });

  it('counts unknown sources as "other", and untagged visits as nothing', () => {
    expect(sourceOf('?utm_source=jamies-secret-list')).toBe('other');
    expect(sourceOf('')).toBeNull();
    expect(sourceOf('?utm_medium=email')).toBeNull();
  });

  it('every source is an allowed event name, so the server accepts it', () => {
    for (const s of SOURCES) expect(isEvent(`arrived:${s}`)).toBe(true);
    expect(isEvent('arrived:jamies-secret-list')).toBe(false);
  });
});
