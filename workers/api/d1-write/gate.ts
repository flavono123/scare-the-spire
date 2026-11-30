import { WRITE_PAUSED_KEY } from "../../../src/lib/write-source-flags";
import { withTimeout, type D1Database } from "../d1";

/**
 * The `write.paused` kill switch (docs/SUPABASE_EXIT_PLAN.md 7.3 step 5): while it is `on`, every
 * /api/write/* answers 503 write_paused with Retry-After. Read from D1 runtime_flags and kept in
 * isolate memory; a value older than FRESH_MS is re-read. When the row cannot be read and no value
 * younger than STALE_MAX_MS is in memory, writes are not paused.
 */

export const GATE_SQL = "SELECT value FROM runtime_flags WHERE key = ?1";
export const GATE_WAIT_MS = 1_000;
export const FRESH_MS = 30_000;
export const STALE_MAX_MS = 5 * 60_000;

let memory: { paused: boolean; readAt: number } | null = null;

export function resetWriteGateForTest(): void {
  memory = null;
}

export async function writesPaused(db: D1Database | null | undefined, now = Date.now()): Promise<boolean> {
  if (memory && now - memory.readAt < FRESH_MS) return memory.paused;
  if (!db) return false;
  try {
    const row = await withTimeout(db.prepare(GATE_SQL).bind(WRITE_PAUSED_KEY).first<{ value: string }>(), GATE_WAIT_MS);
    const paused = row?.value === "on";
    memory = { paused, readAt: Date.now() };
    return paused;
  } catch {
    return memory !== null && now - memory.readAt < STALE_MAX_MS ? memory.paused : false;
  }
}
