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
