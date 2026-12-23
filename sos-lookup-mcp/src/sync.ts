// Sync: a full backfill in entity ID order, then only the rows the state changed. Each run does a bounded amount
// of work and saves its position after every page, so a cron can carry a multi-million-row backfill to completion.
import type { Directory } from "./shards";
import { readSync, saveSync, writeEntities, type SyncState } from "./store";
import type { Entity, Source } from "./types";

export const pageSize = 5000;

export type SyncResult = { state: string; phase: SyncState["phase"]; pages: number; rows: number; done: boolean };

export async function syncSource(
  db: Directory,
  source: Source,
  { maxPages = 10, deadline = Date.now() + 10 * 60_000, now = () => new Date() } = {},
): Promise<SyncResult> {
  let s: SyncState = (await readSync(db, source.state)) ?? {
    state: source.state,
    phase: "backfill",
    // Changes made while the backfill runs are pulled afterwards; an hour's margin covers clock and publish lag.
    backfill_started: new Date(now().getTime() - 3600_000).toISOString(),
    cursor_id: null,
    high_water: null,
    rows_written: 0,
    last_run: null,
    last_error: null,
  };
  let pages = 0,
    rows = 0,
    done = false;
  try {
    while (pages < maxPages && Date.now() < deadline) {
      const raw =
        s.phase === "backfill"
          ? await source.backfill(s.cursor_id, pageSize)
          : await source.changes(s.high_water!, s.cursor_id, pageSize);
      const entities = raw.map((r) => source.toEntity(r)).filter((e): e is Entity => !!e);
      await writeEntities(db, entities);
      pages++;
      rows += entities.length;
      const last = raw.at(-1);
      if (last?.entityid) {
        s.cursor_id = last.entityid;
        if (s.phase === "incremental") s.high_water = last[":updated_at"] ?? s.high_water;
      }
      s.rows_written += entities.length;
      if (raw.length < pageSize) {
        if (s.phase === "backfill") {
          s = { ...s, phase: "incremental", high_water: s.backfill_started, cursor_id: null };
          continue;
        }
        done = true;
        break;
      }
      s.last_error = null;
      s.last_run = now().toISOString();
      await saveSync(db, s);
    }
    s.last_error = null;
  } catch (e) {
    s.last_error = e instanceof Error ? e.message.slice(0, 300) : "Sync failed";
  }
  s.last_run = now().toISOString();
  await saveSync(db, s);
  if (s.last_error) throw Error(s.last_error);
  return { state: source.state, phase: s.phase, pages, rows, done };
}
