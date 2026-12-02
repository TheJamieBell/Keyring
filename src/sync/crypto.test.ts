import { describe, expect, it } from 'vitest';
import { deriveKeys, newGroupId, newGroupKey, open, parseShareLink, seal, shareLink } from './crypto';

describe('crypto', () => {
  it('round-trips a group through seal/open', async () => {
    const id = newGroupId();
    const k = await deriveKeys(id, newGroupKey());
    const group = { name: 'Lisbon 🌞', members: [{ id: 'a', name: 'Sam' }] };
    const ct = await seal(k, group);
    expect(ct).not.toContain('Lisbon');
    expect(await open(k, ct)).toEqual(group);
  });

  it('pads to hide exact size', async () => {
    const k = await deriveKeys(newGroupId(), newGroupKey());
    const a = await seal(k, { x: 'a' });
    const b = await seal(k, { x: 'a'.repeat(500) });
    expect(a.length).toBe(b.length);
  });

  it('fails with the wrong key or a different group id', async () => {
    const id = newGroupId();
    const key = newGroupKey();
    const ct = await seal(await deriveKeys(id, key), { ok: true });
    await expect(open(await deriveKeys(id, newGroupKey()), ct)).rejects.toThrow();
    await expect(open(await deriveKeys(newGroupId(), key), ct)).rejects.toThrow();
  });

  it('derives a stable write token that differs per group', async () => {
    const id = newGroupId();
    const key = newGroupKey();
    expect((await deriveKeys(id, key)).writeToken).toBe((await deriveKeys(id, key)).writeToken);
    expect((await deriveKeys(newGroupId(), key)).writeToken).not.toBe((await deriveKeys(id, key)).writeToken);
  });

  it('builds and parses share links', () => {
    const id = newGroupId();
    const key = newGroupKey();
    expect(id).toHaveLength(22);
    expect(key).toHaveLength(43);
    expect(parseShareLink(new URL(shareLink('https://x.pages.dev', id, key)))).toEqual({ groupId: id, key });
    expect(parseShareLink(new URL(`https://x.pages.dev/g/${id}`))).toBeNull();
    expect(parseShareLink(new URL(`https://x.pages.dev/g/short#${key}`))).toBeNull();
  });
});
