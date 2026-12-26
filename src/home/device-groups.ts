/**
 * The homepage's way back to saved Split groups. Only the number of groups saved in this browser
 * is shown: never names, emoji, balances or keys.
 */
export function deviceGroupsLabel(n: number): string | null {
  if (!Number.isInteger(n) || n <= 0) return null;
  return n === 1 ? 'Your group on this device' : `Your groups on this device (${n})`;
}
