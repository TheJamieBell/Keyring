/**
 * A live, encrypted group.
 *
 * Holds the last group we read from the server (`server`, at `rev`) plus any
 * edits not yet saved (`pending`). What the screen shows is pending applied on
 * top of server. Saving seals the result and PUTs it against `rev`; on a 409
 * we fetch the newer group and re-apply pending on top, then try again.
 * If the network is down, edits wait and go out when it comes back.
 */
import { SCHEMA_VERSION, type Group } from '../core/model';
import { applyOps, type Op } from '../core/ops';
import { ApiError, OfflineError, deleteBlob, getBlob, putBlob } from './api';
import { deriveKeys, newGroupId, newGroupKey, newOwnerToken, open, seal, sha256B64u, type GroupKeys } from './crypto';

export type SyncState = 'saved' | 'saving' | 'offline' | 'full' | 'error' | 'gone';

export class NotFoundError extends Error {}
export class WrongKeyError extends Error {}

const POLL_MS = 12_000;

function check(g: unknown): Group {
  const x = g as Group;
  if (!x || x.schema !== SCHEMA_VERSION || !Array.isArray(x.members) || !Array.isArray(x.expenses) || !Array.isArray(x.settlements)) {
    throw new WrongKeyError('unexpected group shape');
  }
  return x;
}

export class GroupSession {
  /** Edits not yet saved. Kept in memory only: never written to storage. */
  pending: Op[] = [];
  state: SyncState = 'saved';
  /** True once this device ended the group, so its screen can say so instead of "it has gone". */
  endedHere = false;
  private listeners = new Set<() => void>();
  private flushing = false;
  private timer: number | undefined;

  private constructor(
    public readonly keys: GroupKeys,
    public readonly key: string,
    public server: Group,
    public rev: number,
  ) {}

  get id() {
    return this.keys.groupId;
  }

  get group(): Group {
    return this.pending.length ? applyOps(this.server, this.pending) : this.server;
  }

  /** Make a brand-new group and store it. Returns the owner token, which only this device keeps. */
  static async create(group: Group): Promise<{ session: GroupSession; ownerToken: string }> {
    const id = newGroupId();
    const key = newGroupKey();
    const keys = await deriveKeys(id, key);
    const ownerToken = newOwnerToken();
    const rev = await putBlob(id, {
      baseRev: 0,
      ciphertext: await seal(keys, group),
      writeHash: await sha256B64u(keys.writeToken),
      ownerHash: await sha256B64u(ownerToken),
    });
    return { session: new GroupSession(keys, key, group, rev), ownerToken };
  }

  static async open(id: string, key: string): Promise<GroupSession> {
    const keys = await deriveKeys(id, key);
    let blob;
    try {
      blob = await getBlob(id, undefined, true);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 410)) throw new NotFoundError('gone');
      throw e;
    }
    if (!blob) throw new NotFoundError('gone');
    let group: Group;
    try {
      group = check(await open(keys, blob.ciphertext));
    } catch {
      throw new WrongKeyError('cannot decrypt');
    }
    return new GroupSession(keys, key, group, blob.rev);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private setState(s: SyncState) {
    if (this.state !== s) {
      this.state = s;
      this.emit();
    }
  }

  /** Apply an edit now and save it in the background. */
  update(...ops: Op[]) {
    this.pending.push(...ops);
    this.emit();
    void this.flush();
  }

  async flush(): Promise<void> {
    if (this.flushing || this.state === 'gone') return;
    this.flushing = true;
    let conflicts = 0;
    try {
      while (this.pending.length) {
        this.setState('saving');
        const batch = this.pending.slice();
        const next = applyOps(this.server, batch);
        try {
          this.rev = await putBlob(this.id, { baseRev: this.rev, ciphertext: await seal(this.keys, next) }, this.keys.writeToken);
          this.server = next;
          this.pending = this.pending.slice(batch.length);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409 && conflicts++ < 5) {
            await this.refresh(true);
            if ((this.state as SyncState) === 'gone') return;
            continue;
          }
          // The state changes quietly here; the single emit in `finally` tells listeners.
          if (e instanceof ApiError && (e.status === 404 || e.status === 410)) this.state = 'gone';
          else if (e instanceof ApiError && e.status === 413) this.state = 'full';
          else if (e instanceof OfflineError) this.state = 'offline';
          else this.state = 'error';
          return;
        }
      }
      this.state = 'saved';
    } finally {
      this.flushing = false;
      this.emit();
    }
  }

  /** Fetch the latest version if it changed. `force` skips the not-modified shortcut. */
  async refresh(force = false): Promise<void> {
    try {
      const blob = await getBlob(this.id, force ? undefined : this.rev);
      if (!blob) {
        if (this.state === 'offline') void this.flush().then(() => this.state === 'offline' || this.setState('saved'));
        return;
      }
      this.server = check(await open(this.keys, blob.ciphertext));
      this.rev = blob.rev;
      if (this.state === 'offline' && !this.pending.length) this.state = 'saved';
      this.emit();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 410)) this.setState('gone');
      else if (e instanceof OfflineError) this.setState('offline');
    }
  }

  /** Poll while the page is visible; refresh on focus; retry saves when back online. */
  start() {
    const tick = () => {
      if (document.visibilityState === 'visible') void (this.pending.length ? this.flush() : this.refresh());
    };
    this.timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    window.addEventListener('online', tick);
    this.stop = () => {
      window.clearInterval(this.timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
      window.removeEventListener('online', tick);
    };
  }

  stop() {}

  /** Delete the group from the server for everyone. Needs the owner token. */
  async end(ownerToken: string) {
    await deleteBlob(this.id, ownerToken);
    this.stop();
    this.endedHere = true;
    this.setState('gone');
  }
}
