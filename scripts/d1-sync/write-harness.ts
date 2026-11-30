/**
 * Shared harness for the D1 write specs: the Worker env on a local SQLite D1, identity cookies per
 * user, and request helpers that go through the real main Worker and /api router. Any network call
 * fails the spec: the Worker has no upstream since step 7.
 */
import { IDENTITY_COOKIE_NAME } from "../../src/lib/identity-cookies";
import { resetWriteGateForTest } from "../../workers/api/d1-write/gate";
import { signIdentityCookie } from "../../workers/api/identity/cookie";
import mainWorker from "../../workers/main-worker";
import { SqliteD1 } from "./write-sqlite-d1";

export const ORIGIN = "https://testbed.example.workers.dev";
export const USER = "4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f";
export const OTHER = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";
export const IDENTITY_SECRET = "spec-identity-secret-0123456789abcdef";

export class Ctx {
  pending: Promise<unknown>[] = [];
  waitUntil(promise: Promise<unknown>) {
    this.pending.push(promise);
  }
  async drain() {
    while (this.pending.length) await Promise.allSettled(this.pending.splice(0));
  }
}

export type Harness = Awaited<ReturnType<typeof setupHarness>>;

export async function setupHarness(options: { dataEnv?: "production" | "development" } = {}) {
  const fetches: string[] = [];
  globalThis.fetch = (async (input: Request | string | URL) => {
    fetches.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network in the D1 write specs");
  }) as typeof fetch;
  resetWriteGateForTest();
  const db = new SqliteD1();
  const at = new Date().toISOString();
  const env: Record<string, unknown> = {
    API_DATA_ENV: options.dataEnv ?? "development",
    API_IDENTITY_SECRET: IDENTITY_SECRET,
    DB: db,
    ASSETS: { fetch: async () => new Response("asset") },
    PATCH_WORKER: { fetch: async () => new Response("patch") },
  };
  const ctx = new Ctx();
  const cookies: Record<string, string> = {
    [USER]: await signIdentityCookie(IDENTITY_SECRET, USER),
    [OTHER]: await signIdentityCookie(IDENTITY_SECRET, OTHER),
  };

  async function call(path: string, init: { method?: string; body?: unknown; raw?: string; as?: string | null; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    const as = init.as === undefined ? USER : init.as;
    if (as) headers.cookie = `${IDENTITY_COOKIE_NAME}=${cookies[as]}`;
    let body: string | undefined;
    if (init.raw !== undefined) {
      body = init.raw;
      headers["content-type"] ??= "application/json";
      headers["content-length"] = String(new TextEncoder().encode(body).byteLength);
    } else if (init.body !== undefined) {
      body = JSON.stringify(init.body);
      headers["content-type"] = "application/json";
      headers["content-length"] = String(new TextEncoder().encode(body).byteLength);
    }
    const response = await mainWorker.fetch(new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers, body }), env as never, ctx as never);
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: response.status, json: json as Record<string, unknown> & unknown[], headers: response.headers, text };
  }

  function setFlag(key: string, value: string | null) {
    if (value === null) db.run("DELETE FROM runtime_flags WHERE key = ?1", key);
    else db.run("INSERT INTO runtime_flags (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value, at);
    resetWriteGateForTest();
  }

  /** Rows left in the step 5 outbox table (kept until its drop migration): writes add none. */
  function outboxCount(): number {
    return Number(db.one("SELECT count(*) AS n FROM outbox")?.n ?? 0);
  }

  return { db, env, ctx, call, setFlag, outboxCount, fetches };
}
