/**
 * The keys scripts/runtime-flags.ts may set, each with the values it accepts. Kept apart from the
 * script (which runs wrangler on import) so specs can check the rules. Since step 7 the only key the
 * Worker reads is the write kill switch; rows of the migration keys left in runtime_flags are ignored.
 */
import { WRITE_PAUSED_KEY, WRITE_PAUSED_VALUES } from "../src/lib/write-source-flags";

export type KeyRule = { values: string; accepts: (value: string) => boolean };

export const oneOf = (values: readonly string[]): KeyRule => ({ values: values.join(", "), accepts: (value) => values.includes(value) });

export const KNOWN_KEYS: ReadonlyMap<string, KeyRule> = new Map<string, KeyRule>([
  // While on, every /api/write/* answers 503 write_paused (workers/api/d1-write/gate.ts).
  [WRITE_PAUSED_KEY, oneOf(WRITE_PAUSED_VALUES)],
]);

export type FlagSetCheck = { ok: true } | { ok: false; message: string };

/** Whether `set <key> <value>` may run against the target (before any wrangler call). */
export function checkFlagSet(
  key: string | undefined,
  value: string | undefined,
  target: { env: "testbed" | "production"; remote: boolean; confirmProduction: boolean },
): FlagSetCheck {
  const rule = key ? KNOWN_KEYS.get(key) : undefined;
  if (!rule) return { ok: false, message: `unknown key: ${key}` };
  if (!value || !rule.accepts(value)) return { ok: false, message: `value for ${key} must be ${rule.values}` };
  if (target.env === "production" && target.remote && !target.confirmProduction) {
    return { ok: false, message: "changing production needs --confirm-production (after the user approves)" };
  }
  return { ok: true };
}
