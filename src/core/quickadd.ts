/**
 * Quick-add parser: turns a typed line into a draft expense.
 *
 *   "48 dinner, everyone except Jo"   → £48, "Dinner", everyone but Jo
 *   "£12.50 taxi with Priya"          → me and Priya
 *   "drinks 30 for Sam and Alex"      → just Sam and Alex
 *   "120 airbnb paid by Sam"          → Sam paid, everyone shares
 *
 * It never throws. Anything it can't understand is reported back so the form
 * can show it and let the person fix it. The default is always "everyone".
 */
import type { Id, Member } from './model';
import { currencyFromToken, digits } from './currency';
import { parseAmount } from './money';

export interface QuickAddDraft {
  /** In minor units of `currency` (or of the group's currency when that's null). */
  amount: number | null;
  /** A currency that was typed ("€48", "48 euros", "USD 20", "£12"), or null if none was. */
  currency: string | null;
  title: string;
  /** Who shares the cost. Defaults to every member. */
  among: Id[];
  /**
   * How they were chosen: 'everyone' (nobody named), 'except' ("everyone but Jo"),
   * or 'only' ("for Priya and Jo"). Everyone/except costs include people who join later.
   */
  mode: 'everyone' | 'except' | 'only';
  /** Who paid. null means "me" (the person typing). */
  paidBy: Id | null;
  /** Words that looked like names but matched nobody in the group. */
  unknown: string[];
}

const EXCLUDE = ['except', 'apart from', 'but not', 'but', 'minus', 'without', 'not'];
const EVERYONE = ['everyone', 'everybody', 'all of us', 'all', 'us all', 'the group'];
const ONLY = ['split between', 'split with', 'between', 'just', 'only', 'for'];
const WITH = ['with', 'me and'];
const ME = new Set(['me', 'myself', 'i']);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (list: string[]) => list.map(esc).join('|');

/** Match a typed name to a member: exact (case-insensitive) first, then a unique prefix. */
export function matchMember(typed: string, members: Member[]): Member | null {
  const t = typed.trim().toLowerCase();
  if (!t) return null;
  const exact = members.filter((m) => m.name.trim().toLowerCase() === t);
  if (exact.length === 1) return exact[0]!;
  const prefix = members.filter((m) => m.name.trim().toLowerCase().startsWith(t));
  return prefix.length === 1 ? prefix[0]! : null;
}

function parseNames(text: string, members: Member[], me: Id | null, unknown: string[]): Id[] {
  const ids: Id[] = [];
  for (const raw of text.split(/\s*(?:,|&|\+|\band\b)\s*/i)) {
    const part = raw.replace(/[.!?]+$/, '').trim();
    if (!part) continue;
    if (ME.has(part.toLowerCase())) {
      if (me) ids.push(me);
      continue;
    }
    const m = matchMember(part, members);
    if (m) ids.push(m.id);
    else unknown.push(part);
  }
  return [...new Set(ids)];
}

function tidyTitle(s: string): string {
  const t = s.replace(/\s+/g, ' ').replace(/^[\s,;:\-–—]+|[\s,;:\-–—]+$/g, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export function parseQuickAdd(input: string, members: Member[], me: Id | null = null, groupCurrency = 'GBP'): QuickAddDraft {
  const everyone = members.map((m) => m.id);
  const unknown: string[] = [];
  let text = ` ${input.trim()} `;

  // 1. Amount: the first thing that looks like money, with any currency typed next to it:
  //    "€48", "48€", "48 euros", "EUR 48", "48eur", "¥3000", "$20".
  let amount: number | null = null;
  let currency: string | null = null;
  const amountRe = /(?:^|\s)(?:([A-Za-z]{3})\s?)?([£$€¥₩₹฿₺₪]?)(\d[\d,]*(?:\.\d{1,2})?)([£$€¥₩₹฿₺₪]|[A-Za-zł]+)?(?=[\s,]|$)/g;
  for (let am = amountRe.exec(text); am; am = amountRe.exec(text)) {
    const [whole, before, sym, num, after] = am;
    const typed = (sym && currencyFromToken(sym, groupCurrency)) || (before && currencyFromToken(before, groupCurrency)) || null;
    let cur = typed;
    let end = am.index + whole.length;
    let start = am.index;
    if (before && !typed) start += before.length + 1; // a word like "for" before the number isn't a currency
    let trailing: string | null = null;
    if (after) {
      trailing = currencyFromToken(after, groupCurrency);
      if (!trailing) continue; // "48kg", "2nd": not an amount
      cur ??= trailing;
    } else {
      // "48 euros": the next word.
      const next = /^\s+([^\s,]+)/.exec(text.slice(end));
      const w = next && !cur ? currencyFromToken(next[1]!, groupCurrency) : null;
      if (w) {
        cur = w;
        end += next![0].length;
      }
    }
    const parsed = parseAmount(num!, digits(cur ?? groupCurrency));
    if (parsed === null) continue;
    currency = cur;
    amount = parsed;
    text = text.slice(0, start) + ' ' + text.slice(end);
    break;
  }

  // 2. Payer: "paid by Sam" anywhere, or "Sam paid" at the start.
  let paidBy: Id | null = null;
  const paidByRe = /[\s,]paid by\s+([^,]+?)(?=\s*(?:,|$|\b(?:for|with|except|split|between|just|only)\b))/i;
  const leadRe = /^\s*([^\s,]+(?:\s[^\s,]+)?)\s+paid\b/i;
  const pb = paidByRe.exec(text) ?? leadRe.exec(text);
  if (pb) {
    const who = pb[1]!.trim();
    const m = ME.has(who.toLowerCase()) ? null : matchMember(who, members);
    if (m || ME.has(who.toLowerCase())) {
      paidBy = m?.id ?? null;
      text = text.slice(0, pb.index) + ' ' + text.slice(pb.index + pb[0].length);
    }
  }

  // 3. Who shares it: find the earliest people-clause keyword.
  const clauseRe = new RegExp(
    `[\\s,](?:(${words(EVERYONE)})(?:\\s*,?\\s*(?:${words(EXCLUDE)})\\s+(.+))?|(${words(EXCLUDE)})\\s+(.+)|(${words(ONLY)})\\s+(.+)|(${words(WITH)})\\s+(.+))\\s*$`,
    'i',
  );
  let among = everyone;
  let mode: QuickAddDraft['mode'] = 'everyone';
  const cm = clauseRe.exec(text);
  if (cm) {
    const [, all, allBut, excl, exclNames, only, onlyNames, withKw, withNames] = cm;
    if (all !== undefined) {
      const out = allBut ? parseNames(allBut, members, me, unknown) : [];
      among = everyone.filter((id) => !out.includes(id));
      if (out.length) mode = 'except';
    } else if (excl !== undefined) {
      const out = parseNames(exclNames!, members, me, unknown);
      among = everyone.filter((id) => !out.includes(id));
      if (out.length) mode = 'except';
    } else if (only !== undefined) {
      const ids = parseNames(onlyNames!, members, me, unknown);
      if (ids.length) {
        among = ids;
        mode = 'only';
      }
    } else if (withKw !== undefined) {
      const ids = parseNames(withNames!, members, me, unknown);
      if (ids.length) {
        among = [...new Set([...(me ? [me] : []), ...ids])];
        mode = 'only';
      }
    }
    text = text.slice(0, cm.index);
  }

  return { amount, currency, title: tidyTitle(text), among, mode, paidBy, unknown };
}
