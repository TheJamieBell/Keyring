/**
 * What this device remembers. Stored only in this browser, never sent anywhere.
 * Every access is wrapped: private windows and blocked storage must not break the app.
 */

export interface SavedGroup {
  id: string;
  key: string;
  /** Cached for the "Your groups" list so it renders without decrypting. */
  name: string;
  emoji: string;
  colour: string;
  /** Which member this device is. */
  me?: string;
  /** Only on the creator's devices. Needed to end the session. */
  ownerToken?: string;
  /** For "Since you last looked". */
  lastSeenAt?: number;
  openedAt: number;
}

const KEY = 'keyring.groups.v1';

function read(): SavedGroup[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedGroup[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: SavedGroup[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the app still works for this visit */
  }
}

export function savedGroups(): SavedGroup[] {
  return read().sort((a, b) => b.openedAt - a.openedAt);
}

export function savedGroup(id: string): SavedGroup | undefined {
  return read().find((g) => g.id === id);
}

export function saveGroup(entry: Partial<SavedGroup> & Pick<SavedGroup, 'id'>) {
  const list = read();
  const i = list.findIndex((g) => g.id === entry.id);
  if (i === -1) list.push({ key: '', name: '', emoji: '', colour: 'sun', openedAt: Date.now(), ...entry });
  else list[i] = { ...list[i]!, ...entry };
  write(list);
}

export function forgetGroup(id: string) {
  write(read().filter((g) => g.id !== id));
}
