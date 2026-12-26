/**
 * Small pieces of wording for the group screens, kept here so they can be tested.
 * Nothing in here touches the DOM.
 */

/** Under "Costs" when every cost is settled. */
export function settledLine(n: number): string {
  return n === 1 ? 'That cost is settled.' : `All ${n} costs are settled.`;
}

/** The button that opens the full list of costs. */
export function seeAllLabel(total: number, settled: number): string {
  if (total === 1 && settled === 1) return 'See the settled cost';
  if (settled === 0 || settled === total) return `See all ${total} costs`;
  return `See all ${total} costs (${settled} settled)`;
}

/** "Offline · 2 changes waiting". */
export function offlineLine(waiting: number): string {
  if (waiting <= 0) return 'Offline';
  return `Offline · ${waiting} ${waiting === 1 ? 'change' : 'changes'} waiting`;
}

/** "3 changes from Ben and Priya", "5 changes from Ben, Priya and others". */
export function changesFrom(n: number, names: string[]): string {
  const [a, b] = names;
  if (names.length <= 1) return `${n} changes from ${a ?? 'others'}`;
  if (names.length === 2) return `${n} changes from ${a} and ${b}`;
  return `${n} changes from ${a}, ${b} and others`;
}
