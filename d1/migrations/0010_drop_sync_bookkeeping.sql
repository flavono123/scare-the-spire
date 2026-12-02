-- Supabase exit step 7 retired the mirror, the sync, the shadow reads and the reconcile job, so the
-- 0003 bookkeeping tables have no reader or writer left. Their rows are copies or logs of data that
-- lives in the other tables (no open rejects, no queued raws when dropped). Indexes go with them.
-- Generated from docs/supabase-exit/d1-schema/schema.src.sql by gen_schema.py: edit the source
-- and regenerate (check.py fails when they differ). Once applied to a remote database, never
-- change this file; add a new migration section to the source instead.

DROP TABLE IF EXISTS outbox;
DROP TABLE IF EXISTS sync_state;
DROP TABLE IF EXISTS sync_rejects;
DROP TABLE IF EXISTS sync_pending_raw;
DROP TABLE IF EXISTS sync_checks;
DROP TABLE IF EXISTS shadow_stats;
DROP TABLE IF EXISTS shadow_diffs;
