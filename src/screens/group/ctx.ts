/** What every group screen shares: the live session, who you are, and small helpers. */
import type { Activity, Group, Id } from '../../core/model';
import { formatMoney } from '../../core/money';
import { newId, type Op } from '../../core/ops';
import { memberName } from '../../core/summary';
import type { GroupSession } from '../../sync/session';

export interface Ctx {
  session: GroupSession;
  root: HTMLElement;
  /** The member this device is. Undefined until a name is picked. */
  me: Id | undefined;
  /** When this device last opened the group, for "new" markers. */
  since: number;
  go: (path: string) => void;
  /** Redraw the current screen. */
  redraw: () => void;
  /**
   * What the screen remembers between redraws, in memory only (never stored,
   * never sent). Lets a redraw show what changed without losing your place.
   */
  view: ViewMemory;
}

export interface ViewMemory {
  /** A cost this device just added or edited: its row is tinted, scrolled to and focused once. */
  justSaved?: { id: string; until: number; focus: boolean };
  /** Newest activity time already shown, for the "what changed" line. Unset until the first draw. */
  lastSeenActivityAt?: number;
  /** The "what changed" line currently showing, and when it goes. */
  changed?: { text: string; until: number; fresh: boolean };
  /** The hero figure last drawn, so a change can be marked. */
  hero?: string;
  /** Once the creator's "Send the link" card has gone, it never comes back this visit. */
  shareFirstDone?: boolean;
  /** The all-square mascot has had its one swing. */
  swung?: boolean;
  /** The interactive element (by data-k) last used on the group screen, to put focus back after a sheet. */
  lastKey?: string;
}

/** Distributive Omit, so each Activity variant keeps its own fields. */
type ActivityBody = Activity extends infer A ? (A extends Activity ? Omit<A, 'id' | 'at' | 'by'> : never) : never;

/** An activity log op for something `by` just did. */
export function logOp(by: Id, body: ActivityBody): Op {
  return { t: 'log', entry: { id: newId(), at: Date.now(), by, ...body } as Activity };
}

export const moneyOf = (g: Group) => (p: number) => formatMoney(p, g.currency);

/** "You" / "you" for the viewer, the member's name otherwise. */
export function namer(g: Group, me: Id | undefined) {
  return {
    who: (id: Id) => (id === me ? 'You' : memberName(g, id)),
    whom: (id: Id) => (id === me ? 'you' : memberName(g, id)),
    name: (id: Id) => memberName(g, id),
  };
}

export function initial(name: string) {
  return [...name.trim()][0]?.toUpperCase() ?? '?';
}

/**
 * Costs with an edit that hasn't reached the server, while saving is stuck
 * (offline, full or failing). During a normal quick save this is empty, so
 * rows don't flicker "Not saved yet" on every add.
 */
export function unsavedCostIds(session: GroupSession): Set<string> {
  if (session.state === 'saved' || session.state === 'saving') return new Set();
  const ids = new Set<string>();
  for (const op of session.pending) {
    if (op.t === 'putExpense') ids.add(op.expense.id);
    else if (op.t === 'patchExpense') ids.add(op.id);
  }
  return ids;
}
