import { isNoCount } from '../analytics/track';
/** Thin client for the sync Worker. Only ciphertext and tokens cross this boundary. */

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public rev?: number,
  ) {
    super(code);
  }
}

/** Thrown when the network is down, as opposed to the server saying no. */
export class OfflineError extends Error {}

async function call(path: string, init: RequestInit): Promise<Response> {
  // A device marked "don't count" also keeps its group saves and opens out of the totals.
  const headers = new Headers(init.headers);
  if (isNoCount()) headers.set('X-Keyring-No-Count', '1');
  try {
    return await fetch(`${BASE}/api/blob/${path}`, { ...init, headers, cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    throw new OfflineError('offline');
  }
}

async function fail(res: Response): Promise<never> {
  let body: { error?: string; rev?: number } = {};
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  throw new ApiError(res.status, body.error ?? `http_${res.status}`, body.rev);
}

/** Returns null when unchanged since `knownRev`. */
export async function getBlob(id: string, knownRev?: number, firstLoad = false): Promise<{ rev: number; ciphertext: string } | null> {
  const headers: Record<string, string> = {};
  if (knownRev) headers['If-None-Match'] = `"${knownRev}"`;
  // Lets the server count "a group was opened" without counting every poll.
  if (firstLoad) headers['X-Keyring-Open'] = '1';
  const res = await call(id, { method: 'GET', headers });
  if (res.status === 304) return null;
  if (!res.ok) return fail(res);
  return res.json();
}

export async function putBlob(
  id: string,
  body: { baseRev: number; ciphertext: string; writeHash?: string; ownerHash?: string },
  writeToken?: string,
): Promise<number> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (writeToken) headers.Authorization = `Bearer ${writeToken}`;
  const res = await call(id, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (!res.ok) return fail(res);
  return ((await res.json()) as { rev: number }).rev;
}

export async function deleteBlob(id: string, ownerToken: string): Promise<void> {
  const res = await call(id, { method: 'DELETE', headers: { 'X-Owner-Token': ownerToken } });
  if (!res.ok && res.status !== 204) return fail(res);
}
