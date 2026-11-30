/**
 * GET answers from D1 after step 7 (docs/SUPABASE_EXIT_PLAN.md 7.3): every public and personal GET
 * route goes through the real router to its D1 adapter on a local SQLite copy of the schema, with the
 * headers its Supabase answer carried (rows: X-Slseoun-Api-Env; envelopes; R3r text/plain). An input
 * the adapter cannot bind is 400, a D1 error 503, and leftover read./source. flags change nothing.
 * Adapter bodies against Supabase were compared in step 2 (docs/supabase-exit/D1_SCHEMA_DESIGN.md 6).
 *   pnpm exec tsx scripts/d1-read-store.spec.ts
 */
import assert from "node:assert/strict";

import { IDENTITY_COOKIE_NAME } from "../src/lib/identity-cookies";
import { HISTORY_RUN_RAW_PATH } from "../src/lib/history-runs-api-rules";
import { D1_ADAPTERS } from "../workers/api/d1-adapters";
import { answerText } from "../workers/api/d1-adapters/rows";
import { signIdentityCookie } from "../workers/api/identity/cookie";
import { API_ROUTES, apiRouter } from "../workers/api/routes";
import { resetNavForTest } from "../workers/api/routes/nav";
import { SqliteD1 } from "./d1-sync/write-sqlite-d1";

const DEV = "development";
const SECRET = "spec-identity-secret-0123456789abcdef";
const USER = "4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f";
const U = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const RUN = "r0000000000000a1";
const TS = "2026-11-01T00:00:00.000000Z";

let checks = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    checks += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

class Ctx {
  pending: Promise<unknown>[] = [];
  waitUntil(promise: Promise<unknown>) {
    this.pending.push(promise);
  }
}

function seed(db: SqliteD1) {
  db.run("INSERT INTO posts (service, id, user_id, nickname, summary, created_at) VALUES ('combo', ?1, ?2, '닉', 's', ?3)", U(1), USER, TS);
  db.run("INSERT INTO post_combo (post_id, content, content_text) VALUES (?1, '[]', '콤보 본문')", U(1));
  db.run("INSERT INTO posts (service, id, user_id, nickname, summary, created_at) VALUES ('history_course', ?1, ?2, '닉', 'SEED', ?3)", RUN, USER, TS);
  db.run("INSERT INTO post_history_course (post_id, seed, build, \"character\", ascension, win, acts_count) VALUES (?1, 'SEED', 'v', 'C', 0, 1, 3)", RUN);
  db.run("INSERT INTO post_history_course_file (post_id, raw) VALUES (?1, '{\"seed\":\"SEED\"}')", RUN);
  db.run("INSERT INTO comments (id, story_id, user_id, nickname, content, created_at) VALUES (?1, 'sts2-codex:card:bash', ?2, '닉', '좋은 카드', ?3)", U(9), USER, TS);
}

const PUBLIC_CASES: Array<{ route: string; path: string }> = [
  { route: "read.nav", path: "/api/read/nav" },
  { route: "read.engagement", path: "/api/read/engagement?threads=sts2-codex:card:bash&likes=sts2-codex:card:bash&reactions=card:bash:0.107.1&philosophers=card:bash" },
  { route: "read.engagement-counts", path: "/api/read/engagement-counts" },
  { route: "read.colorful-philosophers.week", path: "/api/read/colorful-philosophers/week" },
  { route: "read.colorful-philosophers.post", path: `/api/read/colorful-philosophers/post?id=${U(2)}` },
  { route: "read.colorful-philosophers.reel", path: "/api/read/colorful-philosophers/reel" },
  { route: "read.profile.nicknames", path: "/api/read/profile/nicknames" },
  { route: "read.puzzlebox.leaderboard", path: "/api/read/puzzlebox/leaderboard?game=connections&boards=1:4,2:4&board=total&offset=0&around_me=0" },
  { route: "read.history-runs", path: "/api/read/history-runs?view=recent" },
  { route: "read.history-run", path: `/api/read/history-run?id=${RUN}&view=detail` },
  { route: "read.history-run.raw", path: `${HISTORY_RUN_RAW_PATH}?id=${RUN}` },
  { route: "read.history-runs.engagement", path: `/api/read/history-runs/engagement?ids=${RUN}` },
  { route: "read.stories", path: "/api/read/stories?limit=100" },
  { route: "read.toybox-feed", path: "/api/read/toybox-feed?service=combo&sort=latest" },
  { route: "read.defragment-feed", path: "/api/read/defragment-feed?sort=latest" },
  { route: "read.defragment-runs", path: "/api/read/defragment-runs?sort=latest" },
  { route: "read.toybox-post", path: `/api/read/toybox-post?service=combo&id=${U(1)}` },
  { route: "read.favorite-tournament.presets", path: "/api/read/favorite-tournament/presets" },
  { route: "read.favorite-tournament.stats", path: `/api/read/favorite-tournament/stats?id=${U(3)}` },
  { route: "read.pagestorm.posts", path: "/api/read/pagestorm/posts" },
  { route: "read.defragment-body", path: `/api/read/defragment-body?service=combo&id=${U(1)}` },
  { route: "read.this-or-that.like-counts", path: `/api/read/this-or-that/like-counts?ids=${U(4)}` },
  { route: "read.this-or-that.vote-summaries", path: `/api/read/this-or-that/vote-summaries?ids=${U(4)}` },
];

const ME_CASES: Array<{ route: string; path: string }> = [
  { route: "me.engagement", path: "/api/me/engagement?likes=sts2-codex:card:bash" },
  { route: "me.mailbox", path: "/api/me/mailbox" },
  { route: "me.profile.stats", path: "/api/me/profile/stats" },
  { route: "me.profile.activity", path: "/api/me/profile/activity" },
  { route: "me.profile.inquiries", path: "/api/me/profile/inquiries" },
  { route: "me.puzzlebox.leaderboard", path: "/api/me/puzzlebox/leaderboard?game=connections&boards=1:4&board=total&offset=0&around_me=1" },
  { route: "me.puzzlebox.standings", path: "/api/me/puzzlebox/standings?game=connections&boards=1:4" },
  { route: "me.history-runs", path: "/api/me/history-runs" },
  { route: "me.pagestorm.drafts", path: "/api/me/pagestorm/drafts" },
  { route: "me.this-or-that.likes", path: `/api/me/this-or-that/likes?ids=${U(4)}` },
  { route: "me.this-or-that.votes", path: `/api/me/this-or-that/votes?ids=${U(4)}` },
];

async function main() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("no network");
  }) as typeof fetch;
  const db = new SqliteD1();
  seed(db);
  const env = { DB: db, API_DATA_ENV: DEV, API_IDENTITY_SECRET: SECRET };
  const cookie = `${IDENTITY_COOKIE_NAME}=${await signIdentityCookie(SECRET, USER)}`;
  const get = async (path: string, headers: Record<string, string> = {}, override: Record<string, unknown> = {}) => {
    const response = await apiRouter.handle(new Request(`https://testbed.example${path}`, { headers }), { ...env, ...override } as never, new Ctx());
    return { response, body: await response.text() };
  };

  await check("every GET route has a case here and a D1 adapter", () => {
    for (const route of API_ROUTES.filter((item) => item.method === "GET")) {
      const cases = route.access === "public" ? PUBLIC_CASES : ME_CASES;
      assert.ok(cases.some((item) => item.route === route.id), `case for ${route.id}`);
      assert.ok(D1_ADAPTERS[route.id], `adapter for ${route.id}`);
    }
  });

  for (const item of PUBLIC_CASES) {
    await check(`${item.route}: 200 from its D1 adapter with the expected headers`, async () => {
      resetNavForTest();
      const { response, body } = await get(item.path);
      assert.equal(response.status, 200, `${item.path}: ${body}`);
      assert.equal(response.headers.get("x-slseoun-api"), "1");
      if (item.route === "read.nav") {
        assert.equal(response.headers.get("cache-control"), "public, max-age=30");
        return;
      }
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const answer = await D1_ADAPTERS[item.route]({ db, dataEnv: DEV, url: new URL(`https://x${item.path}`), userId: null, now: Date.now() });
      if (item.route === "read.history-run.raw") {
        assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
        assert.equal(body, "{\"seed\":\"SEED\"}");
      } else {
        assert.equal(body, answerText(answer));
        assert.equal(response.headers.get("x-slseoun-api-env"), Array.isArray(answer) ? DEV : null, "rows carry the env header");
      }
    });
  }

  for (const item of ME_CASES) {
    await check(`${item.route}: the cookie's user from D1; no cookie 401`, async () => {
      const { response, body } = await get(item.path, { cookie });
      assert.equal(response.status, 200, `${item.path}: ${body}`);
      assert.equal((await get(item.path)).response.status, 401);
    });
  }

  await check("R3r: a run that is not shared answers an empty text body", async () => {
    const { response, body } = await get(`${HISTORY_RUN_RAW_PATH}?id=missing`);
    assert.deepEqual([response.status, body], [200, ""]);
  });

  await check("input: a cursor D1 cannot compare is 400", async () => {
    const { response } = await get(`/api/read/toybox-feed?service=combo&sort=latest&score=0&created_at=2026-01-01T00:00:00&cursor_id=${U(1)}`);
    assert.equal(response.status, 400);
  });

  await check("a D1 error is 503 unavailable, logged by route id", async () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      db.failNext = "D1 down";
      const { response } = await get("/api/read/stories?limit=100");
      assert.deepEqual([response.status, response.headers.get("retry-after")], [503, "30"]);
    } finally {
      console.log = original;
    }
    assert.ok(lines.includes("api d1read read.stories unavailable"), lines.join("\n"));
  });

  await check("leftover read./source./sync. flags change nothing", async () => {
    db.run("INSERT INTO runtime_flags (key, value, updated_at) VALUES ('read.stories', 'supabase', ?1), ('source.stories', 'supabase', ?1), ('sync.enabled', 'on', ?1)", TS);
    assert.equal((await get("/api/read/stories?limit=100")).response.status, 200);
  });

  globalThis.fetch = realFetch;
  console.log(`d1-read-store: ${checks} checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
