import { describe, expect, it } from 'vitest';
import { SheetHistory, depthOf, type HistoryPort } from './history';

/** A fake window.history: a list of entries with one href, and a task queue for setTimeout(0). */
function fakeHistory(href = '/g/abc#secret-key') {
  const entries: { state: unknown; href: string }[] = [{ state: null, href }];
  let index = 0;
  const tasks = new Map<number, () => void>();
  let nextTask = 1;
  const pops: unknown[] = [];
  const port: HistoryPort = {
    state: () => entries[index]!.state,
    push: (state) => {
      entries.splice(index + 1);
      entries.push({ state, href: entries[index]!.href });
      index++;
    },
    replace: (state) => {
      entries[index] = { state, href: entries[index]!.href };
    },
    back: () => {
      index--;
      pops.push(entries[index]!.state);
    },
    scrollY: () => 1234,
    schedule: (fn) => {
      const id = nextTask++;
      tasks.set(id, fn);
      return id;
    },
    cancel: (id) => void tasks.delete(id as number),
  };
  const runTasks = () => {
    for (const [id, fn] of [...tasks]) {
      tasks.delete(id);
      fn();
    }
  };
  return { port, entries, get index() { return index; }, runTasks, pops, userBack: () => { index--; return entries[index]!.state; } };
}

describe('sheets in history', () => {
  it('opening pushes depth + 1 with the same href (the key never moves)', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    const a = h.open('a', null);
    expect(a.depth).toBe(1);
    expect(f.entries).toHaveLength(2);
    expect(f.entries.every((e) => e.href === '/g/abc#secret-key')).toBe(true);
    expect(depthOf(f.port.state())).toBe(1);
    const b = h.open('b', null);
    expect(b.depth).toBe(2);
    expect(f.entries).toHaveLength(3);
  });

  it('closing by hand goes back one entry, and that popstate is ignored', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    h.open('a', null);
    h.close('a');
    expect(f.index).toBe(1); // back is scheduled, not immediate
    f.runTasks();
    expect(f.index).toBe(0);
    expect(h.pop(f.pops.at(-1))).toEqual([]);
    expect(h.stack).toHaveLength(0);
  });

  it('close-then-open in the same task claims the entry: no back, no growth, root opener kept', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string, string>(f.port);
    h.open('menu', 'dots-button');
    h.close('menu');
    const invite = h.open('invite', 'invite-button-inside-menu');
    f.runTasks();
    expect(f.pops).toHaveLength(0);
    expect(f.entries).toHaveLength(2);
    expect(invite.depth).toBe(1);
    expect(invite.rootOpener).toBe('dots-button');
    // Closing the claimed sheet goes back to the page.
    h.close('invite');
    f.runTasks();
    expect(f.index).toBe(0);
  });

  it('a popstate to a lower depth closes the right number of sheets, top first', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    h.open('a', null);
    h.open('b', null);
    h.open('c', null);
    const closing = h.pop({ sheet: 1 });
    expect(closing?.map((e) => e.sheet)).toEqual(['c', 'b']);
    expect(h.stack.map((e) => e.sheet)).toEqual(['a']);
    expect(h.pop(null)?.map((e) => e.sheet)).toEqual(['a']);
    // No sheets left: the page routes as normal.
    expect(h.pop(null)).toBeNull();
  });

  it('Back closes only the top of stacked sheets', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    h.open('all-costs', null);
    h.open('cost', null);
    expect(h.pop(f.userBack())?.map((e) => e.sheet)).toEqual(['cost']);
    expect(h.stack).toHaveLength(1);
  });

  it('a sheet closed from underneath hands its entry down and drops the spare one', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string, string>(f.port, (opener, sheet) => opener.startsWith(sheet));
    h.open('all', 'list-button');
    h.open('cost', 'all:row');
    h.close('all');
    expect(f.index).toBe(1);
    expect(h.pop(f.pops.at(-1))).toEqual([]);
    expect(h.stack.map((e) => [e.sheet, e.depth, e.rootOpener])).toEqual([['cost', 1, 'list-button']]);
    expect(h.pop(f.userBack())?.map((e) => e.sheet)).toEqual(['cost']);
  });

  it('navigating away cancels a scheduled back and reports a sheet entry', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    h.open('menu', null);
    h.close('menu');
    expect(h.leaving()).toBe(true);
    f.runTasks();
    expect(f.pops).toHaveLength(0);
    h.reset();
    expect(h.stack).toHaveLength(0);
  });

  it('state payloads only ever carry sheet and y', () => {
    const f = fakeHistory();
    const h = new SheetHistory<string>(f.port);
    h.open('a', null);
    h.open('b', null);
    h.close('b');
    h.open('c', null);
    for (const e of f.entries) {
      if (e.state === null) continue;
      for (const k of Object.keys(e.state as object)) expect(['sheet', 'y']).toContain(k);
    }
    expect(f.entries[0]!.state).toEqual({ y: 1234 });
  });

  it('reads depth defensively', () => {
    expect(depthOf(null)).toBe(0);
    expect(depthOf({ sheet: 'x' })).toBe(0);
    expect(depthOf({ sheet: -1 })).toBe(0);
    expect(depthOf({ sheet: 2, y: 9 })).toBe(2);
  });
});
