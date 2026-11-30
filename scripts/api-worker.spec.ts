/**
 * The Worker API after step 7: config, router signals, page responses (no flag cookies) and
 * /api/read/nav's api_cache snapshot rebuilt from D1 (docs/supabase-exit/STEP1_DESIGN.md 4, 8).
 * D1 is a local SQLite copy of the schema; any network call fails the spec.
 * Usage: tsx scripts/api-worker.spec.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isPageRequest, readCookie } from "../workers/api/page-request";
import { isCrossSiteWrite } from "../workers/api/router";
import { NAV_LEASE_SQL, NAV_SAVE_SQL, resetNavForTest } from "../workers/api/routes/nav";
import mainWorker from "../workers/main-worker";
import { SqliteD1 } from "./d1-sync/write-sqlite-d1";

const ORIGIN = "https://testbed.example.workers.dev";

class Ctx {
  pending: Promise<unknown>[] = [];
  waitUntil(promise: Promise<unknown>) {
    this.pending.push(promise);
  }
  async drain() {
    while (this.pending.length) await Promise.allSettled(this.pending.splice(0));
  }
}

const html = (body = "<!DOCTYPE html><html><head></head><body>page</body></html>") =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", etag: "\"abc\"" } });

function assets() {
  return {
    fetch: async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (pathname.includes("not-found") || pathname.includes("404")) return new Response("missing", { status: 404 });
      if (request.headers.get("if-none-match") === "\"abc\"") return new Response(null, { status: 304, headers: { etag: "\"abc\"" } });
      return html();
    },
  };
}

function patchWorker() {
  return { fetch: async () => new Response(html().body, html()) };
}

/** A D1 whose every statement fails, like an outage. */
const downD1 = {
  prepare: () => ({ bind() { return this; }, all: async () => { throw new Error("D1 down"); }, first: async () => { throw new Error("D1 down"); }, run: async () => { throw new Error("D1 down"); } }),
  batch: async () => { throw new Error("D1 down"); },
};

const env = (db: unknown, extra: Record<string, unknown> = {}) => ({ API_DATA_ENV: "development", DB: db, ASSETS: assets(), PATCH_WORKER: patchWorker(), ...extra });

function get(path: string, init: RequestInit = {}) {
  return new Request(`${ORIGIN}${path}`, init);
}

async function nav(db: unknown, ctx: Ctx, init: RequestInit = {}, extra: Record<string, unknown> = {}) {
  return mainWorker.fetch(get("/api/read/nav", init), env(db, extra) as never, ctx);
}

function checkWranglerConfig() {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
  const prod = config.d1_databases?.find((db: { binding: string }) => db.binding === "DB");
  const testbed = config.env?.testbed?.d1_databases?.find((db: { binding: string }) => db.binding === "DB");
  assert.ok(prod?.database_id && testbed?.database_id, "both D1 bindings have ids (no auto-create on deploy)");
  assert.notEqual(prod.database_id, testbed.database_id, "testbed flags must never flip production");
  assert.equal(prod.database_name, "slseoun-prod");
  assert.equal(testbed.database_name, "slseoun-testbed");
  assert.deepEqual(config.assets?.run_worker_first, ["/api/*"]);
  for (const vars of [config.vars, config.env?.testbed?.vars]) {
    for (const key of ["API_DATA_ENV", "API_SUPABASE_URL", "API_SUPABASE_KEY", "API_RUNTIME_FLAGS"]) assert.equal(vars?.[key], undefined, key);
  }
}

function seed(db: SqliteD1) {
  const recent = new Date(Date.now() - 60_000).toISOString().replace("Z", "000Z");
  db.run("INSERT INTO posts (service, id, user_id, nickname, summary, created_at) VALUES ('combo', '00000000-0000-4000-8000-000000000001', '4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f', '닉', 's', '2026-11-04T09:12:33.120456Z')");
  db.run("INSERT INTO comments (id, story_id, user_id, nickname, content, created_at) VALUES ('00000000-0000-4000-8000-0000000000c1', 'sts2-codex:card:bash', '4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f', '닉', ?1, ?2)", `${"긴 댓글 ".repeat(60)}끝`, recent);
}

async function main() {
  const realFetch = globalThis.fetch;
  const fetches: string[] = [];
  globalThis.fetch = (async (input: Request | string | URL) => {
    fetches.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network");
  }) as typeof fetch;
  checkWranglerConfig();

  assert.equal(readCookie(get("/", { headers: { cookie: "a=1; slseoun_id=v1.x; b=2" } }), "slseoun_id"), "v1.x");
  assert.equal(isPageRequest(get("/compendium/cards"), new URL(`${ORIGIN}/compendium/cards`)), true);
  assert.equal(isPageRequest(get("/patches/0.107.1"), new URL(`${ORIGIN}/patches/0.107.1`)), true);
  for (const path of ["/_patches/patch.css", "/images/x.webp", "/fonts/a.woff2", "/robots.txt", "/api/read/nav", "/api/link-preview"]) {
    assert.equal(isPageRequest(get(path), new URL(`${ORIGIN}${path}`)), false, path);
  }
  assert.equal(isPageRequest(get("/", { method: "POST" }), new URL(`${ORIGIN}/`)), false);

  // --- Cross-site rule -------------------------------------------------------
  const url = new URL(`${ORIGIN}/api/write/x`);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST" }), url), false, "no headers: old browser");
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), url), false);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }), url), true);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { "sec-fetch-site": "same-site" } }), url), true);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { origin: "https://evil.example" } }), url), true);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { origin: "null" } }), url), true);
  assert.equal(isCrossSiteWrite(get("/api/write/x", { method: "POST", headers: { origin: ORIGIN } }), url), false);

  // --- Router signals ----------------------------------------------------------
  {
    resetNavForTest();
    const db = new SqliteD1();
    const ctx = new Ctx();
    const unknown = await mainWorker.fetch(get("/api/read/nope"), env(db) as never, ctx);
    assert.equal(unknown.status, 409);
    assert.equal(unknown.headers.get("x-slseoun-api"), "1");
    assert.deepEqual(await unknown.json(), { error: "surface_legacy", reason: "no_route" });
    assert.equal((await mainWorker.fetch(get("/api/read/patches/0.107.1"), env(db) as never, ctx)).status, 409, "never reaches the patch Worker");
    assert.equal((await mainWorker.fetch(get("/api/read/nav/"), env(db) as never, ctx)).status, 409);
    const post = await mainWorker.fetch(get("/api/read/nav", { method: "POST" }), env(db) as never, ctx);
    assert.deepEqual([post.status, post.headers.get("allow")], [405, "OPTIONS, GET, HEAD"]);
    const options = await mainWorker.fetch(get("/api/read/nav", { method: "OPTIONS" }), env(db) as never, ctx);
    assert.deepEqual([options.status, options.headers.get("access-control-allow-origin")], [204, null]);
    assert.equal((await mainWorker.fetch(get("/api/read/nav?x=1"), env(db) as never, ctx)).status, 400);

    for (const [label, extra] of [["no binding", { DB: undefined }], ["no data env", { API_DATA_ENV: undefined }], ["bad env", { API_DATA_ENV: "staging" }]] as const) {
      const response = await mainWorker.fetch(get("/api/read/nav"), env(db, extra) as never, new Ctx());
      assert.deepEqual([response.status, (await response.json()).error], [503, "unavailable"], label);
    }

    // The QA cookies and leftover flag rows of the migration change nothing.
    db.run("INSERT INTO runtime_flags (key, value, updated_at) VALUES ('path.nav', 'legacy', 'x'), ('read.nav', 'supabase', 'x')");
    seed(db);
    resetNavForTest();
    const qa = await nav(db, new Ctx(), { headers: { cookie: "slseoun_qa=no-supabase; slseoun_qa_path=comments" } });
    assert.equal(qa.status, 200);

    const linkPreview = await mainWorker.fetch(get("/api/link-preview?url=x"), env(db) as never, new Ctx());
    assert.equal(linkPreview.headers.get("x-slseoun-api"), null, "other /api paths keep their handlers");
  }

  // --- Pages: no flag cookies, no D1 read -------------------------------------------
  {
    const db = new SqliteD1();
    for (const make of [
      () => get("/compendium/cards"),
      () => get("/compendium/cards", { headers: { "if-none-match": "\"abc\"" } }),
      () => get("/compendium/cards", { method: "HEAD" }),
      () => get("/patches/0.107.1"),
      () => get("/no-such-page"),
      () => get("/compendium/cards", { headers: { cookie: "slseoun_rf=v1.nav; slseoun_idm=cookie" } }),
    ]) {
      const baseline = await mainWorker.fetch(make(), { ASSETS: assets(), PATCH_WORKER: patchWorker() } as never, new Ctx());
      const page = await mainWorker.fetch(make(), env(db) as never, new Ctx());
      assert.equal(page.status, baseline.status);
      assert.deepEqual([...page.headers], [...baseline.headers], `headers for ${make().url}`);
      assert.equal(page.headers.get("set-cookie"), null);
    }
    assert.equal(db.log.length, 0, "pages read no D1");
  }

  // --- /api/read/nav --------------------------------------------------------------
  {
    resetNavForTest();
    const db = new SqliteD1();
    seed(db);
    const ctx = new Ctx();
    const first = await nav(db, ctx);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("cache-control"), "public, max-age=30");
    const body = await first.json();
    assert.deepEqual([body.v, body.env], [1, "development"]);
    assert.equal(body.latest.combo, "2026-11-04T09:12:33.120Z", "ISO normalized to ms and Z");
    assert.equal(body.latest["history-course"], null);
    assert.equal(body.courier.length, 1);
    assert.equal([...body.courier[0].text].length, 160, "courier text capped");
    await ctx.drain();
    const row = db.one("SELECT body, fetched_at FROM api_cache WHERE key = 'nav'")!;
    assert.ok(row.body, "snapshot saved to D1");

    // Within 30 s the isolate answers from memory.
    const before = db.log.length;
    assert.equal((await nav(db, ctx)).status, 200);
    assert.equal(db.log.length, before);

    // HEAD: the snapshot without a body.
    resetNavForTest();
    const head = await nav(db, ctx, { method: "HEAD" });
    assert.deepEqual([head.status, head.body], [200, null]);

    // Stale row: served at once, refreshed by one isolate.
    db.run("UPDATE api_cache SET fetched_at = fetched_at - 61000 WHERE key = 'nav'");
    resetNavForTest();
    assert.equal((await nav(db, ctx)).status, 200);
    await ctx.drain();
    assert.ok(Number(db.one("SELECT fetched_at FROM api_cache WHERE key = 'nav'")!.fetched_at) > Number(row.fetched_at) - 1000);

    // A cached body for another data env is ignored.
    db.run("UPDATE api_cache SET body = ?1 WHERE key = 'nav'", JSON.stringify({ ...body, env: "production" }));
    resetNavForTest();
    assert.equal((await (await nav(db, new Ctx())).json()).env, "development");

    // Lease guards: a fresh row cannot be leased; only the lease holder saves.
    const lease = await db.prepare(NAV_LEASE_SQL).bind("nav", Date.now() + 10_000, Date.now(), Date.now() - 60_000).run();
    assert.equal(lease.meta?.changes, 0, "lease requires a stale row");
    const save = await db.prepare(NAV_SAVE_SQL).bind("nav", "{}", Date.now(), 12345).run();
    assert.equal(save.meta?.changes, 0, "only the lease holder saves");

    // D1 down with nothing in memory: 503, not cacheable.
    resetNavForTest();
    const unavailable = await nav(downD1, new Ctx());
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get("cache-control"), "private, no-store");
    assert.equal(unavailable.headers.get("retry-after"), "30");
  }

  // --- Other GETs: HEAD reads no rows; a D1 failure is 503 ----------------------------
  {
    const db = new SqliteD1();
    const head = await mainWorker.fetch(get("/api/read/stories", { method: "HEAD" }), env(db) as never, new Ctx());
    assert.deepEqual([head.status, head.body, db.log.length], [200, null, 0]);
    const down = await mainWorker.fetch(get("/api/read/stories"), env(downD1) as never, new Ctx());
    assert.deepEqual([down.status, (await down.json()).error], [503, "unavailable"]);
    const ok = await mainWorker.fetch(get("/api/read/stories"), env(db) as never, new Ctx());
    assert.equal(ok.status, 200);
  }

  assert.deepEqual(fetches, [], "nothing reached the network");
  globalThis.fetch = realFetch;
  console.log("api-worker spec passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
