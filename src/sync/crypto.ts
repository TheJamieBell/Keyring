/**
 * The locked box. Everything here runs in the browser; keys never leave it.
 *
 * Share link: /g/<groupId>#<key>
 *   groupId  16 random bytes (128-bit), base64url. Sent to the server as the blob's address.
 *   key      32 random bytes (256-bit), base64url. After the '#', so browsers never send it.
 *
 * From the one link key we derive (HKDF-SHA-256):
 *   - the AES-GCM encryption key, and
 *   - a write token. The server stores only its SHA-256 hash and requires the token
 *     for writes, so someone who learns only the group ID (say from a log line)
 *     can't overwrite the blob.
 * The group ID is bound in as AES-GCM additional data, so a blob can't be swapped
 * under a different ID without failing to decrypt.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomB64u(bytes: number): string {
  return toB64u(crypto.getRandomValues(new Uint8Array(bytes)));
}

export const newGroupId = () => randomB64u(16);
export const newGroupKey = () => randomB64u(32);
/** Random token kept only on the creator's devices; needed to end the session. */
export const newOwnerToken = () => randomB64u(32);

export async function sha256B64u(text: string): Promise<string> {
  return toB64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}

export interface GroupKeys {
  groupId: string;
  aes: CryptoKey;
  /** Sent as a bearer token on PUT. */
  writeToken: string;
}

export async function deriveKeys(groupId: string, linkKey: string): Promise<GroupKeys> {
  const raw = fromB64u(linkKey);
  if (raw.length !== 32) throw new Error('bad key');
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const salt = enc.encode(`keyring/v1/${groupId}`);
  const aes = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('enc') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const wt = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('write') }, base, 256);
  return { groupId, aes, writeToken: toB64u(new Uint8Array(wt)) };
}

/** Pad to a multiple of 1 KiB so the stored size only hints roughly at how much is in the group. */
const PAD = 1024;

export async function seal(keys: GroupKeys, value: unknown): Promise<string> {
  const body = enc.encode(JSON.stringify(value));
  const padded = new Uint8Array(Math.ceil((body.length + 4) / PAD) * PAD);
  new DataView(padded.buffer).setUint32(0, body.length);
  padded.set(body, 4);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(keys.groupId) }, keys.aes, padded);
  const out = new Uint8Array(1 + 12 + ct.byteLength);
  out[0] = 1; // format version
  out.set(iv, 1);
  out.set(new Uint8Array(ct), 13);
  return toB64u(out);
}

export async function open<T = unknown>(keys: GroupKeys, ciphertext: string): Promise<T> {
  const bytes = fromB64u(ciphertext);
  if (bytes[0] !== 1) throw new Error('unknown format');
  const iv = bytes.slice(1, 13);
  const pt = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(keys.groupId) }, keys.aes, bytes.slice(13)),
  );
  const len = new DataView(pt.buffer).getUint32(0);
  return JSON.parse(dec.decode(pt.slice(4, 4 + len))) as T;
}

/** Parse "/g/<id>#<key>". Returns null if the link isn't a complete group link. */
export function parseShareLink(url: { pathname: string; hash: string }): { groupId: string; key: string } | null {
  const m = /^\/g\/([A-Za-z0-9_-]{22,64})\/?$/.exec(url.pathname);
  const key = url.hash.replace(/^#/, '');
  if (!m || !/^[A-Za-z0-9_-]{43}$/.test(key)) return null;
  return { groupId: m[1]!, key };
}

export function shareLink(origin: string, groupId: string, key: string): string {
  return `${origin}/g/${groupId}#${key}`;
}
