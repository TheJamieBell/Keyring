/**
 * Daily totals, kept in one SQLite-backed Durable Object.
 * Rows are (day, event name, count). Nothing else.
 */
import { DurableObject } from 'cloudflare:workers';

/** How long daily totals are kept. */
const KEEP_DAYS = 400;

export interface StatsRead {
  days: string[];
  counts: Record<string, Record<string, number>>;
}

export class Stats extends DurableObject<Record<string, unknown>> {
  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        // Search phrases were collected briefly and are no longer kept: drop any that exist.
        `CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name));
         DROP TABLE IF EXISTS searches;`,
      );
    });
  }

  /** Add one to each name (repeats count twice). */
  async add(day: string, names: string[]): Promise<void> {
    const sql = this.ctx.storage.sql;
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
    return { days: [...days].sort(), counts };
  }
}
