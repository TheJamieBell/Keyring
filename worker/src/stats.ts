/**
 * Daily totals, kept in one SQLite-backed Durable Object.
 * Rows are (day, event name, count). Nothing else.
 * Plus the first day each version of the event list was seen (a number and a date,
 * the same for everyone), so newer events aren't shown as zeros before they existed.
 */
import { DurableObject } from 'cloudflare:workers';

/** How long daily totals are kept. */
const KEEP_DAYS = 400;

export interface StatsRead {
  days: string[];
  counts: Record<string, Record<string, number>>;
  /** First day any count was stored (within the retention window). */
  firstDay?: string;
  /** Version of the event list → first day a batch with that version arrived. */
  versions?: Record<string, string>;
}

export class Stats extends DurableObject<Record<string, unknown>> {
  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        // Search phrases were collected briefly and are no longer kept: drop any that exist.
        `CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name));
         DROP TABLE IF EXISTS searches;
         CREATE TABLE IF NOT EXISTS versions (v INTEGER PRIMARY KEY, first_day TEXT NOT NULL);`,
      );
    });
  }

  /** Add one to each name (repeats count twice). v: the sender's event-list version, if any. */
  async add(day: string, names: string[], v?: number): Promise<void> {
    const sql = this.ctx.storage.sql;
    if (v !== undefined) sql.exec('INSERT OR IGNORE INTO versions (v, first_day) VALUES (?, ?)', v, day);
    for (const name of names) {
      sql.exec('INSERT INTO counts (day, name, n) VALUES (?, ?, 1) ON CONFLICT (day, name) DO UPDATE SET n = n + 1', day, name);
    }
    // Tidy up now and then.
    if (Math.random() < 0.01) {
      const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
      sql.exec('DELETE FROM counts WHERE day < ?', cutoff);
    }
  }

  async read(fromDay: string): Promise<StatsRead> {
    const sql = this.ctx.storage.sql;
    const counts: StatsRead['counts'] = {};
    const days = new Set<string>();
    for (const r of sql.exec<{ day: string; name: string; n: number }>('SELECT day, name, n FROM counts WHERE day >= ? ORDER BY day', fromDay)) {
      (counts[r.name] ??= {})[r.day] = r.n;
      days.add(r.day);
    }
    const first = sql.exec<{ d: string | null }>('SELECT MIN(day) AS d FROM counts').toArray()[0]?.d ?? undefined;
    const versions: Record<string, string> = {};
    for (const r of sql.exec<{ v: number; first_day: string }>('SELECT v, first_day FROM versions')) versions[String(r.v)] = r.first_day;
    return { days: [...days].sort(), counts, firstDay: first, versions };
  }
}
