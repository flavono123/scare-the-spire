import {
  HISTORY_RUN_RAW_PATH,
  isHistoryRunsView,
  isHistoryRunView,
  isRunId,
  parseRunIds,
} from "../../../src/lib/history-runs-api-rules";
import type { ApiRoute } from "../router";

/**
 * The history-runs group (docs/supabase-exit/STEP1_DESIGN.md 9.6). Shares go one run per request to
 * /api/write/history-runs/share (d1-write/index.ts); the batch routes answer 409 single_run_required.
 */

/** One upload batch; the client sends what the user picked (raw files up to 2 MB). */
const UPLOAD_MAX_BYTES = 24 * 1024 * 1024;
const COVER_SPEC_MAX_BYTES = 16 * 1024;

const idQuery = { id: isRunId };

export const historyRunsRoutes: readonly ApiRoute[] = [
  {
    id: "read.history-runs",
    method: "GET",
    path: "/api/read/history-runs",
    group: "history-runs",
    access: "public",
    query: { view: isHistoryRunsView },
    rateLimit: "ip",
  },
  {
    id: "read.history-run",
    method: "GET",
    path: "/api/read/history-run",
    group: "history-runs",
    access: "public",
    query: { id: isRunId, view: isHistoryRunView },
    rateLimit: "ip",
  },
  {
    id: "read.history-run.raw",
    method: "GET",
    path: HISTORY_RUN_RAW_PATH,
    group: "history-runs",
    access: "public",
    query: idQuery,
    rateLimit: "ip",
  },
  {
    id: "read.history-runs.engagement",
    method: "GET",
    path: "/api/read/history-runs/engagement",
    group: "history-runs",
    access: "public",
    query: { ids: (value: string) => parseRunIds(value) !== null },
    rateLimit: "ip",
  },
  {
    id: "me.history-runs",
    method: "GET",
    path: "/api/me/history-runs",
    group: "history-runs",
    access: "me",
    query: idQuery,
  },
  {
    id: "write.history-runs.create",
    method: "POST",
    path: "/api/write/history-runs",
    group: "history-runs",
    access: "write",
    query: {},
    rawBody: { maxBytes: UPLOAD_MAX_BYTES },
  },
  {
    id: "write.history-runs.batch",
    method: "POST",
    path: "/api/write/history-runs/batch",
    group: "history-runs",
    access: "write",
    query: {},
    rawBody: { maxBytes: UPLOAD_MAX_BYTES },
  },
  {
    id: "write.history-runs.cover",
    method: "PATCH",
    path: "/api/write/history-runs/cover",
    group: "history-runs",
    access: "write",
    query: idQuery,
    body: { maxBytes: COVER_SPEC_MAX_BYTES + 1024 },
  },
  {
    id: "write.history-runs.nicknames",
    method: "POST",
    path: "/api/write/history-runs/nicknames",
    group: "history-runs",
    access: "write",
    query: {},
    body: { maxBytes: 1024 },
  },
  {
    id: "write.history-runs.delete",
    method: "DELETE",
    path: "/api/write/history-runs",
    group: "history-runs",
    access: "write",
    query: idQuery,
  },
];
