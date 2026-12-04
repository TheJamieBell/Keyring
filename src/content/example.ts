/**
 * The worked example on /split ("Who owes who"), as sentences.
 *
 * The app (src/screens/create.ts) renders these, and scripts/build-guides.mjs writes the
 * same sentences into the static page. src/static-html.test.ts checks the two match, and
 * that the figures in split-about.json are what the real balance code works out.
 */
import ABOUT from './split-about.json';

export type Example = typeof ABOUT.example;

const pounds = (p: number) => `£${p % 100 ? (p / 100).toFixed(2) : p / 100}`;
const names = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

export function exampleSentences(ex: Example = ABOUT.example) {
  const shares = ex.shares as Record<string, number>;
  return {
    costs: ex.costs.map((c) => `${c.paidBy} paid ${pounds(c.amount)} for ${c.what}, split between ${c.among.length === ex.people.length ? 'everyone' : names(c.among)}.`),
    shares: `Each person's share: ${names(ex.people.map((n) => `${n} ${pounds(shares[n] ?? 0)}`))}.`,
    transfers: ex.transfers.map((t) => `${t.from} pays ${t.to} ${pounds(t.amount)}.`),
  };
}
