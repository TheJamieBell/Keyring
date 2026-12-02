/** Words built from group data: the wrap-up summary and the "since you last looked" feed. */
import { netBalances, simplifyDebts, type Transfer } from './balances';
import type { Group, Id } from './model';
import { formatMoney } from './money';

export function memberName(g: Group, id: Id): string {
  return g.members.find((m) => m.id === id)?.name ?? 'Someone';
}

export function totalSpent(g: Group): number {
  return g.expenses.reduce((a, e) => a + e.amount, 0);
}

export function transfers(g: Group): Transfer[] {
  return simplifyDebts(netBalances(g));
}

/** The public address, used in text people paste into chats. */
export const SITE = 'keyring.site';

/** Plain text for pasting into a group chat. */
export function wrapUpText(g: Group): string {
  const money = (p: number) => formatMoney(p, g.currency);
  const ts = transfers(g);
  const head = `${g.emoji} ${g.name}`.trim();
  const lines = [head, `Total spent: ${money(totalSpent(g))}`];
  if (ts.length === 0) {
    lines.push('', 'All square! Nobody owes anybody.');
  } else {
    lines.push('', `${ts.length === 1 ? 'One transfer' : `${ts.length} transfers`} and we're done:`);
    for (const t of ts) lines.push(`${memberName(g, t.from)} → ${memberName(g, t.to)}: ${money(t.amount)}`);
  }
  lines.push('', `Split with Keyring, free and no sign-up: ${SITE}/split`);
  return lines.join('\n');
}

export interface FeedItem {
  at: number;
  text: string;
}

/** Changes other people made after `since`, newest first. */
export function changesSince(g: Group, since: number, me: Id | undefined, limit = 5): FeedItem[] {
  const money = (p: number) => formatMoney(p, g.currency);
  const items: FeedItem[] = [];
  for (const e of g.expenses) {
    if (e.createdBy === me) continue;
    if (e.createdAt > since) items.push({ at: e.createdAt, text: `${memberName(g, e.createdBy)} added ${e.title}, ${money(e.amount)}` });
    else if (e.updatedAt > since) items.push({ at: e.updatedAt, text: `${memberName(g, e.createdBy)}'s ${e.title} was changed to ${money(e.amount)}` });
  }
  for (const s of g.settlements) {
    if (s.createdBy === me || s.createdAt <= since) continue;
    items.push({ at: s.createdAt, text: `${memberName(g, s.from)} paid ${memberName(g, s.to)} ${money(s.amount)}` });
  }
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}
