/**
 * Keyring Split data model.
 *
 * This whole object is what gets encrypted and stored as one blob. The server
 * never sees it in the clear. Members are labels only: no emails, no accounts.
 *
 * Money is always stored as integer minor units (pence) to avoid float drift.
 */

export const SCHEMA_VERSION = 1;

export type Id = string;

export interface Member {
  id: Id;
  /** Display label chosen by the group, e.g. "Priya". Not an identity. */
  name: string;
  /** When someone first picked this name on a phone. Unset = nobody has yet. */
  joinedAt?: number;
}

/**
 * One line in the group's activity log. Stored with ids and the figures at the
 * time, so the log still reads correctly after a cost is edited or deleted.
 */
export type Activity = { id: Id; at: number; by: Id } & (
  | { t: 'created' }
  | { t: 'cost-added' | 'cost-edited' | 'cost-deleted' | 'cost-restored'; cost: Id; title: string; amount: number }
  | { t: 'paid' | 'payment-removed'; from: Id; to: Id; amount: number }
  | { t: 'joined'; member: Id }
  | { t: 'person-added'; member: Id }
);

/** Keep the log bounded so the encrypted blob stays small. */
export const MAX_ACTIVITY = 300;

/**
 * Split in equal shares.
 *
 * When `everyoneExcept` is set, the cost is shared by every current member
 * except those listed, so people who join the group later are included.
 * `among` is then only a snapshot of who was in at the time (kept so older
 * versions of the app can still read it). Without `everyoneExcept`, the cost
 * is shared by exactly the people in `among`.
 */
export interface EqualSplit {
  kind: 'equal';
  among: Id[];
  everyoneExcept?: Id[];
}

/** One line on an itemised bill, shared equally by whoever ticked it. */
export interface ItemLine {
  id: Id;
  label: string;
  amount: number;
  sharedBy: Id[];
}

/** Itemised bill (paid feature). Anything not covered by items is split equally among `rest`. */
export interface ItemisedSplit {
  kind: 'items';
  items: ItemLine[];
  /** Who shares any remainder (tax, tip, unassigned). Defaults to everyone on the bill. */
  rest: Id[];
}

export type Split = EqualSplit | ItemisedSplit;

export interface Expense {
  id: Id;
  title: string;
  /** Total in minor units. */
  amount: number;
  paidBy: Id;
  split: Split;
  createdAt: number;
  createdBy: Id;
  updatedAt: number;
  /**
   * Set when the cost was paid in another currency. `amount` above is always the
   * group-currency figure (what balances use); this keeps what was actually paid
   * and the rate used, so it can be shown and checked. Older app versions ignore it.
   */
  fx?: ForeignAmount;
}

export interface ForeignAmount {
  /** ISO code, e.g. "EUR". */
  currency: string;
  /** What was paid, in that currency's minor units (cents; whole yen). */
  amount: number;
  /** Group-currency units per one unit of `currency`. */
  rate: number;
  /** 'ecb': the European Central Bank's daily reference rate. 'own': what the payer's bank charged. */
  source: 'ecb' | 'own';
  /** For ECB rates, the day they're from (YYYY-MM-DD). */
  date?: string;
}

/** A repayment: `from` paid `to` back. */
export interface Settlement {
  id: Id;
  from: Id;
  to: Id;
  amount: number;
  createdAt: number;
  createdBy: Id;
}

export interface Group {
  schema: typeof SCHEMA_VERSION;
  name: string;
  emoji: string;
  /** One of the palette's group colours, by token name. */
  colour: string;
  /** ISO 4217 code: the currency balances are worked out in. Chosen when the group is started. */
  currency: string;
  createdAt: number;
  members: Member[];
  expenses: Expense[];
  settlements: Settlement[];
  /** Signed unlock code from the paid Group unlock, if bought. */
  unlock?: { code: string; by: Id };
  /** Newest last. Older groups may not have one. */
  activity?: Activity[];
}

/**
 * What sits around the encrypted blob on the server. `rev` is the version
 * number used for optimistic concurrency: a PUT must name the rev it was based on.
 */
export interface StoredBlob {
  rev: number;
  ciphertext: string;
}
