/**
 * The write kill switch (docs/SUPABASE_EXIT_PLAN.md 7.3): `write.paused` = off | on. While on, every
 * /api/write/* answers 503 `write_paused` with Retry-After; the client resends after that delay.
 * Missing means off. Shared by the Worker, the browser client and scripts/runtime-flags.ts, so keep
 * it free of runtime imports.
 */

export const WRITE_PAUSED_KEY = "write.paused";
export const WRITE_PAUSED_VALUES = ["off", "on"] as const;

/** Error code of the 503 a paused write gets; the only 503 the client resends. */
export const WRITE_PAUSED_ERROR = "write_paused";
export const WRITE_PAUSED_RETRY_AFTER_SECONDS = 3;
