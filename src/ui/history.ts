/**
 * Sheets in the browser history, as pure logic so it can be tested without a browser.
 *
 * Every open sheet owns one history entry with the SAME href as the page (path plus
 * fragment), so the group key never moves and no hashchange fires. The entry's state is
 * only { sheet: depth } (main.ts adds y for scroll). Back closes the top sheet; closing a
 * sheet by hand goes back one entry. A sheet opened straight after another closed (menu >
 * Invite, cost > Edit) takes over the closing sheet's entry instead of growing history.
 *
 * sheet.ts wires this to the real window.history; the tests drive it with a fake port.
 */

export interface HistoryPort {
  /** history.state */
  state(): unknown;
  /** history.pushState(state, '', location.href) */
  push(state: SheetState): void;
  /** history.replaceState(state, '', location.href) */
  replace(state: Record<string, unknown>): void;
  /** history.back() */
  back(): void;
  /** Current scroll position, kept on the entry under a sheet. */
  scrollY(): number;
  /** setTimeout(fn, 0) / clearTimeout */
  schedule(fn: () => void): unknown;
  cancel(handle: unknown): void;
}

export interface SheetState {
  sheet: number;
}

export interface Entry<S, O> {
  sheet: S;
  depth: number;
  /** What focus goes back to when this sheet (or the chain it started) closes. */
  rootOpener: O | null;
}

/** The sheet depth recorded on a history state, 0 for the page itself. */
export function depthOf(state: unknown): number {
  const d = (state as { sheet?: unknown } | null)?.sheet;
  return typeof d === 'number' && Number.isInteger(d) && d > 0 ? d : 0;
}

export class SheetHistory<S, O = unknown> {
  readonly stack: Entry<S, O>[] = [];
  private pending: { handle: unknown; depth: number; rootOpener: O | null } | null = null;
  private ignoreNextPop = false;

  constructor(
    private port: HistoryPort,
    /** Whether an opener element sits inside a sheet (it disappears with it). */
    private inside: (opener: O, sheet: S) => boolean = () => false,
  ) {}

  get depth() {
    return this.stack.at(-1)?.depth ?? 0;
  }

  /** A sheet is opening. Returns its entry (depth and the opener focus returns to). */
  open(sheet: S, opener: O | null): Entry<S, O> {
    let entry: Entry<S, O>;
    if (this.pending) {
      // Close-then-open in the same task: take over the closing sheet's history entry.
      this.port.cancel(this.pending.handle);
      entry = { sheet, depth: this.pending.depth, rootOpener: this.pending.rootOpener ?? opener };
      this.pending = null;
    } else {
      const depth = depthOf(this.port.state()) + 1;
      // Remember where the page was scrolled, on the entry underneath.
      const below = (this.port.state() as Record<string, unknown> | null) ?? {};
      this.port.replace({ ...below, y: this.port.scrollY() });
      this.port.push({ sheet: depth });
      entry = { sheet, depth, rootOpener: opener };
    }
    this.stack.push(entry);
    return entry;
  }

  /**
   * A sheet was closed by the person (X, Esc, backdrop, a button inside it).
   * Returns the entry it had, or undefined if it wasn't open.
   */
  close(sheet: S): Entry<S, O> | undefined {
    const i = this.stack.findIndex((e) => e.sheet === sheet);
    if (i === -1) return undefined;
    const [entry] = this.stack.splice(i, 1) as [Entry<S, O>];
    const above = this.stack.slice(i);
    if (above.length) {
      const topDepth = above.at(-1)!.depth;
      // Closed from underneath (All costs closes itself after opening a cost): the sheets
      // above move down one entry, and the spare entry at the top is dropped.
      for (const e of above) {
        e.depth -= 1;
        if (e.rootOpener !== null && this.inside(e.rootOpener, entry.sheet)) e.rootOpener = entry.rootOpener;
      }
      if (depthOf(this.port.state()) === topDepth) this.goBack();
      return entry;
    }
    if (depthOf(this.port.state()) === entry.depth) {
      const handle = this.port.schedule(() => {
        this.pending = null;
        this.goBack();
      });
      this.pending = { handle, depth: entry.depth, rootOpener: entry.rootOpener };
    }
    return entry;
  }

  private goBack() {
    this.ignoreNextPop = true;
    this.port.back();
  }

  /**
   * popstate. Returns the sheets to close (top first) when the event was about sheets,
   * or null when the page should route as normal.
   */
  pop(state: unknown): Entry<S, O>[] | null {
    if (this.ignoreNextPop) {
      this.ignoreNextPop = false;
      return [];
    }
    const target = depthOf(state);
    if (this.stack.length && target < this.depth) {
      const closing: Entry<S, O>[] = [];
      while (this.stack.length && this.depth > target) closing.push(this.stack.pop()!);
      return closing;
    }
    return null;
  }

  /**
   * The page is navigating away. Cancels a scheduled back and says whether the current
   * entry is a sheet's, so the navigation replaces it (Back then lands on the page under it).
   */
  leaving(): boolean {
    if (this.pending) {
      this.port.cancel(this.pending.handle);
      this.pending = null;
    }
    return depthOf(this.port.state()) > 0;
  }

  /** Every sheet was removed by a route change. */
  reset() {
    this.stack.length = 0;
    if (this.pending) this.port.cancel(this.pending.handle);
    this.pending = null;
  }
}
