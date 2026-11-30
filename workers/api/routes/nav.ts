import { NAV_TABLE_SURFACES, type NavTableSurfaceId } from "../../../src/lib/nav-surfaces";
import { withTimeout, type D1Database } from "../d1";
import type { ApiDataEnv } from "../data-env";
import { apiError, jsonResponse } from "../http";
import type { PublicRoute, PublicRouteContext } from "../router";

/**
 * GET /api/read/nav: the latest post time of each nav surface plus the comment
 * courier (docs/supabase-exit/STEP1_DESIGN.md 8). One D1 row (`api_cache`, key
 * `nav`) is a snapshot shared by every isolate, and a lease lets one isolate
 * rebuild it from D1 (d1-read.ts navFromD1) at most once a minute however many
 * crawlers arrive.
 */

export type NavCourierItem = { id: string; storyId: string; text: string; createdAt: string };

export type NavSnapshotBody = {
  v: 1;
  env: ApiDataEnv;
  fetchedAt: string;
  latest: Record<NavTableSurfaceId, string | null>;
  weekly: { "colorful-philosophers": string | null };
  courier: NavCourierItem[];
};

type SnapshotRow = {
  body: string;
  fetched_at: number;
  lease_until: number;
  fail_count: number;
  fail_until: number;
};

const NAV_KEY = "nav";
export const NAV_MEMORY_MS = 30_000;
export const NAV_REFRESH_AFTER_MS = 60_000;
export const NAV_BLOCKING_AFTER_MS = 24 * 60 * 60_000;
// A refresh nobody waits for (waitUntil) may take longer than one a request waits for. The lease outlives both.
export const NAV_BACKGROUND_DEADLINE_MS = 10_000;
// A blocking first fill stays inside the client's 8 s timeout, after up to 1 s of flag wait.
export const NAV_BLOCKING_DEADLINE_MS = 6_000;
const LEASE_MS = 15_000;
const FAIL_BACKOFF_MS = [60_000, 120_000, 300_000];
export const NAV_CACHE_CONTROL = "public, max-age=30";

export const NAV_SNAPSHOT_SQL =
  "SELECT body, fetched_at, lease_until, fail_count, fail_until FROM api_cache WHERE key = ?1";
// Wins only when no one holds the lease, the failure backoff is over, and the
// row is still stale (?4 = now - refresh age), so a row another isolate just
// saved cannot be leased again by an isolate holding an older copy.
export const NAV_LEASE_SQL =
  "INSERT INTO api_cache (key, body, fetched_at, lease_until, fail_count, fail_until) VALUES (?1, '', 0, ?2, 0, 0) " +
  "ON CONFLICT(key) DO UPDATE SET lease_until = excluded.lease_until " +
  "WHERE api_cache.lease_until < ?3 AND api_cache.fail_until <= ?3 AND api_cache.fetched_at <= ?4";
// Only the holder of this exact lease may write (?4 / ?3 = its lease_until).
export const NAV_SAVE_SQL =
  "UPDATE api_cache SET body = ?2, fetched_at = ?3, lease_until = 0, fail_count = 0, fail_until = 0 WHERE key = ?1 AND lease_until = ?4";
export const NAV_FAIL_SQL =
  "UPDATE api_cache SET lease_until = 0, fail_count = fail_count + 1, fail_until = ?2 WHERE key = ?1 AND lease_until = ?3";

let memory: { body: NavSnapshotBody; fetchedAt: number; loadedAt: number } | null = null;

export function resetNavForTest(): void {
  memory = null;
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function emptyLatest(): Record<NavTableSurfaceId, string | null> {
  return Object.fromEntries(NAV_TABLE_SURFACES.map((surface) => [surface.id, null])) as Record<NavTableSurfaceId, string | null>;
}

/** A cached body, or null when it is missing, malformed, or for another data env. */
export function parseNavBody(text: string | null | undefined, env: ApiDataEnv): NavSnapshotBody | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Partial<NavSnapshotBody>;
    if (parsed?.v !== 1 || parsed.env !== env || typeof parsed.fetchedAt !== "string") return null;
    if (!parsed.latest || typeof parsed.latest !== "object" || !parsed.weekly || !Array.isArray(parsed.courier)) return null;
    const latest = emptyLatest();
    for (const surface of NAV_TABLE_SURFACES) latest[surface.id] = isoOrNull(parsed.latest[surface.id]);
    return {
      v: 1,
      env,
      fetchedAt: parsed.fetchedAt,
      latest,
      weekly: { "colorful-philosophers": typeof parsed.weekly["colorful-philosophers"] === "string" ? parsed.weekly["colorful-philosophers"] : null },
      courier: parsed.courier.filter((item): item is NavCourierItem => (
        typeof item?.id === "string" && typeof item.storyId === "string" && typeof item.text === "string" && typeof item.createdAt === "string"
      )),
    };
  } catch {
    return null;
  }
}

/**
 * Builds a fresh snapshot for the api_cache row (workers/api/d1-read.ts navFromD1). `allFailed` (or
 * no body) means nothing could be read: the row backs off.
 */
export type NavSnapshotSource = (
  context: PublicRouteContext,
  previous: NavSnapshotBody | null,
  now: number,
  deadlineMs: number,
) => Promise<{ body: NavSnapshotBody | null; allFailed: boolean }>;

async function refreshUnderLease(
  context: PublicRouteContext,
  db: D1Database,
  previous: NavSnapshotBody | null,
  failCount: number,
  now: number,
  /** The row exists but its body is unusable (another env, malformed): its age means nothing. */
  ignoreAge: boolean,
  deadlineMs: number,
  source: NavSnapshotSource,
): Promise<NavSnapshotBody | null> {
  const leaseUntil = now + LEASE_MS;
  const staleBefore = ignoreAge ? Number.MAX_SAFE_INTEGER : now - NAV_REFRESH_AFTER_MS;
  const lease = await db.prepare(NAV_LEASE_SQL).bind(NAV_KEY, leaseUntil, now, staleBefore).run();
  if ((lease.meta?.changes ?? 0) !== 1) return null;
  const { body, allFailed } = await source(context, previous, Date.now(), deadlineMs);
  if (allFailed || !body) {
    const backoff = FAIL_BACKOFF_MS[Math.min(failCount + 1, FAIL_BACKOFF_MS.length) - 1];
    await db.prepare(NAV_FAIL_SQL).bind(NAV_KEY, Date.now() + backoff, leaseUntil).run();
    return null;
  }
  const fetchedAt = Date.parse(body.fetchedAt);
  const saved = await db.prepare(NAV_SAVE_SQL).bind(NAV_KEY, JSON.stringify(body), fetchedAt, leaseUntil).run();
  // Our lease ran out and someone else refreshed: keep their row, still answer with ours.
  if ((saved.meta?.changes ?? 0) === 1) memory = { body, fetchedAt, loadedAt: Date.now() };
  return body;
}

function respond(body: NavSnapshotBody): Response {
  return jsonResponse(body, { cacheControl: NAV_CACHE_CONTROL });
}

function unavailable(): Response {
  return apiError("unavailable");
}

async function readSnapshotRow(context: PublicRouteContext): Promise<{ row: SnapshotRow | null; failed: boolean }> {
  if (!context.db) return { row: null, failed: true };
  const statement = context.db.prepare(NAV_SNAPSHOT_SQL).bind(NAV_KEY);
  const read = statement.first<SnapshotRow>();
  context.ctx.waitUntil(read.catch(() => undefined));
  try {
    return { row: await withTimeout(read, 1000), failed: false };
  } catch {
    return { row: null, failed: true };
  }
}

export async function handleNav(context: PublicRouteContext, source: NavSnapshotSource): Promise<Response> {
  const { dataEnv, now } = context;
  if (memory && memory.body.env === dataEnv && now - memory.loadedAt < NAV_MEMORY_MS) {
    return respond(memory.body);
  }

  const { row } = await readSnapshotRow(context);
  let body = row ? parseNavBody(row.body, dataEnv) : null;
  // A row we read but cannot use may be replaced at once; a row we failed to read keeps the age guard.
  const unusableRow = row !== null && body === null;
  let fetchedAt = body && row ? row.fetched_at : 0;
  if (body) {
    memory = { body, fetchedAt, loadedAt: now };
  } else if (memory && memory.body.env === dataEnv) {
    // D1 had nothing usable; the isolate's last value still beats an error.
    body = memory.body;
    fetchedAt = memory.fetchedAt;
  }

  if (!context.allowUpstream || !context.db) return body ? respond(body) : unavailable();

  const age = body ? now - fetchedAt : Infinity;
  const backingOff = row ? now < row.fail_until : false;
  if (age < NAV_REFRESH_AFTER_MS || backingOff) return body ? respond(body) : unavailable();

  const blocking = !body || age >= NAV_BLOCKING_AFTER_MS;
  const refresh = refreshUnderLease(
    context,
    context.db,
    body,
    row?.fail_count ?? 0,
    now,
    unusableRow,
    blocking ? NAV_BLOCKING_DEADLINE_MS : NAV_BACKGROUND_DEADLINE_MS,
    source,
  );
  context.ctx.waitUntil(refresh.catch(() => undefined));
  if (!blocking && body) return respond(body);

  // Nothing usable (first fill, or older than a day): this request waits for its own lease.
  const fresh = await refresh.catch(() => null);
  if (fresh) return respond(fresh);
  return body ? respond(body) : unavailable();
}

export const navRoutes: PublicRoute[] = [
  {
    id: "read.nav",
    method: "GET",
    path: "/api/read/nav",
    group: "nav",
    access: "public",
  },
];
