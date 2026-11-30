/**
 * The operator writes of scripts/admin/admin-writes.ts and the dev pages' reads (admin-reads.ts) after
 * step 7: every write goes to D1 only (no outbox rows), against a local SQLite copy of the D1 schema
 * per env; `write.paused = on` refuses; a dry run writes nothing. D1 calls go through the inlined SQL
 * text a wrangler call carries (toSqlText), as one transaction.
 * Usage: tsx scripts/admin-d1-writes.spec.ts
 */
import assert from "node:assert/strict";

import { DEFAULT_PROFILE_NICKNAMES } from "../src/lib/profile-character-nicknames";
import { toSqlText, type D1Statement } from "../src/lib/d1-sync/statements";
import { WRITE_PAUSED_KEY } from "../src/lib/write-source-flags";
import type { D1EnvName, D1Remote } from "./lib/d1-remote";
import {
  AdminInputError,
  findStoriesByPatchLine,
  relinkStoryPatchLine,
  replyToContactInquiry,
  saveColorfulPhilosopherPostRow,
  saveProfileNicknamePools,
  seedBuiltinTournaments,
  WritesPausedError,
  type AdminDeps,
  type BuiltinTournamentRow,
  type PhilosopherPostRow,
} from "./admin/admin-writes";
import {
  countUncheckedInquiries,
  listPhilosopherPosts,
  philosopherWeekSlots,
  readAdminContactInquiries,
  readAdminNicknamePools,
} from "./admin/admin-reads";
import { SqliteD1 } from "./d1-sync/write-sqlite-d1";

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

const USER = "4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f";
const NOW = Date.parse("2026-11-10T03:04:05.678Z");
const INQUIRY = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const U = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function main() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("no network");
  }) as typeof fetch;
  const d1: Record<D1EnvName, SqliteD1> = { production: new SqliteD1(), testbed: new SqliteD1() };

  function sqliteRemote(env: D1EnvName): D1Remote {
    return {
      env,
      mode: "local",
      async run(statements: readonly D1Statement[]) {
        const db = d1[env];
        const results = await db.batch(statements.map((statement) => db.prepare(toSqlText(statement))));
        return results.map((result) => (result.results ?? []) as Record<string, unknown>[]);
      },
    };
  }

  function deps(extra: Partial<AdminDeps> = {}): AdminDeps {
    let n = 900;
    return { d1: sqliteRemote, now: () => NOW, uuid: () => U((n += 1)), ...extra };
  }

  const pause = (env: D1EnvName, on: boolean) => {
    d1[env].run("DELETE FROM runtime_flags WHERE key = ?1", WRITE_PAUSED_KEY);
    if (on) d1[env].run("INSERT INTO runtime_flags (key, value, updated_at) VALUES (?1, 'on', 'x')", WRITE_PAUSED_KEY);
  };
  // Leftover migration rows must not route anything anywhere.
  for (const env of ["production", "testbed"] as const) {
    d1[env].run("INSERT INTO runtime_flags (key, value, updated_at) VALUES ('source.contact', 'supabase', 'x'), ('source.profile', 'supabase', 'x')");
  }
  const outboxEmpty = () => {
    for (const env of ["production", "testbed"] as const) assert.equal(d1[env].one("SELECT count(*) AS n FROM outbox")!.n, 0, `${env} outbox`);
  };

  d1.production.run(
    "INSERT INTO contact_inquiries (id, user_id, category, message, page_path, service_locale, game_locale, status, created_at) " +
      "VALUES (?1, ?2, 'bug', '버그가 있어요. 확인 부탁드립니다.', '/', 'ko', 'kor', 'new', '2026-11-01T00:00:00.000000Z')",
    INQUIRY,
    USER,
  );

  await check("inquiry reply: the thread, the latest answer and done, on the inquiry's D1 only", async () => {
    assert.equal(await countUncheckedInquiries(deps()), 1);
    const result = await replyToContactInquiry(deps(), { id: INQUIRY, dataEnv: "production", response: " 답장입니다 ", status: "reviewing" });
    assert.equal(result.matched, true);
    const row = d1.production.one("SELECT status, admin_response, reply_seen_at FROM contact_inquiries WHERE id = ?1", INQUIRY)!;
    assert.deepEqual(row, { status: "done", admin_response: "답장입니다", reply_seen_at: null });
    assert.deepEqual(d1.production.rows("SELECT author, message FROM contact_inquiry_messages"), [{ author: "admin", message: "답장입니다" }]);
    assert.equal(await countUncheckedInquiries(deps()), 0);
    assert.equal((await replyToContactInquiry(deps(), { id: U(77).replace("4000", "4abc"), dataEnv: "development", response: "", status: "spam" })).matched, false);
    await assert.rejects(replyToContactInquiry(deps(), { id: "nope", dataEnv: "production", response: "", status: "done" }), AdminInputError);
    const listed = await readAdminContactInquiries(deps());
    assert.equal(listed.count, 1);
    outboxEmpty();
  });

  await check("nickname pools: both databases, read back from production", async () => {
    await saveProfileNicknamePools(deps(), DEFAULT_PROFILE_NICKNAMES);
    const production = d1.production.rows("SELECT character_id, locale FROM profile_character_nickname_pools ORDER BY 1, 2");
    assert.ok(production.length > 0);
    assert.deepEqual(d1.testbed.rows("SELECT character_id, locale FROM profile_character_nickname_pools ORDER BY 1, 2"), production);
    const read = await readAdminNicknamePools(deps());
    assert.equal(read.error, undefined);
    assert.equal(read.rows.length, production.length);
    assert.ok(Array.isArray(read.rows[0].nicknames), "nicknames parsed");
    outboxEmpty();
  });

  const post: PhilosopherPostRow = {
    week_start: "2026-11-09", slot: "card", resource_type: "card", resource_id: "bash", name_ko: "강타", name_en: "Bash",
    image_url: null, body: "본문", game_version: "0.107.1",
  };

  await check("philosopher post: upsert on the env's D1 keeps the first id", async () => {
    const first = await saveColorfulPhilosopherPostRow(deps(), "development", post);
    assert.equal(first.saved?.id, U(901));
    const again = await saveColorfulPhilosopherPostRow(deps(), "development", { ...post, body: "고친 본문" });
    assert.deepEqual([again.saved?.id, again.saved?.body], [U(901), "고친 본문"]);
    assert.equal((await listPhilosopherPosts(deps(), "testbed")).length, 1);
    assert.equal((await listPhilosopherPosts(deps(), "production")).length, 0);
    await saveColorfulPhilosopherPostRow(deps(), "production", post);
    assert.deepEqual(await philosopherWeekSlots(deps(), "2026-11-09"), ["card"]);
    outboxEmpty();
  });

  await check("builtin tournaments: insert new, update existing by preset key", async () => {
    const row = (title: string): BuiltinTournamentRow => ({
      nickname: "슬서운", title, note: "", preset_key: "builtin:relics", game_version: "0.107.1",
      pool: [{ type: "relic", id: "anchor" }, { type: "relic", id: "lantern" }], env: "production", created_at: "2026-11-01T00:00:00.000Z",
    });
    await seedBuiltinTournaments(deps(), [row("유물")]);
    await seedBuiltinTournaments(deps(), [row("유물 월드컵")]);
    assert.deepEqual(d1.production.rows("SELECT title, user_id FROM posts WHERE service = 'favorite_tournament'"), [{ title: "유물 월드컵", user_id: null }]);
    assert.equal(d1.testbed.rows("SELECT * FROM posts").length, 0);
    outboxEmpty();
  });

  await check("story relink: both databases, then the relinked stories", async () => {
    for (const env of ["production", "testbed"] as const) {
      d1[env].run(
        "INSERT INTO community_stories (id, user_id, nickname, sentence, game, entity_type, entity_id, patch_line_id, source, tags, linked_entities, created_at) " +
          "VALUES (?1, ?2, '닉', '이야기입니다', 'sts2', 'card', 'bash', 'v0.1:1', 'v0.1', '[]', '[]', '2026-11-01T00:00:00.000000Z')",
        env === "production" ? U(51) : U(52),
        USER,
      );
    }
    assert.equal((await findStoriesByPatchLine(deps(), "v0.1:1")).length, 2);
    const result = await relinkStoryPatchLine(deps(), { oldId: "v0.1:1", newId: "v0.1:2", entityType: "relic", entityId: "anchor" });
    assert.deepEqual(result.relinked.map((row) => row.env).sort(), ["development", "production"]);
    assert.equal(d1.production.one("SELECT entity_id FROM community_stories")!.entity_id, "anchor");
    outboxEmpty();
  });

  await check("write.paused refuses before anything is written; a dry run writes nothing", async () => {
    pause("production", true);
    await assert.rejects(saveColorfulPhilosopherPostRow(deps(), "production", { ...post, slot: "relic" }), WritesPausedError);
    await assert.rejects(saveProfileNicknamePools(deps(), DEFAULT_PROFILE_NICKNAMES), WritesPausedError);
    assert.deepEqual(await philosopherWeekSlots(deps(), "2026-11-09"), ["card"]);
    pause("production", false);
    const lines: string[] = [];
    await saveColorfulPhilosopherPostRow(deps({ dryRun: true, log: (line) => lines.push(line) }), "production", { ...post, slot: "relic" });
    assert.deepEqual(await philosopherWeekSlots(deps(), "2026-11-09"), ["card"]);
    assert.ok(lines.some((line) => line.startsWith("dry run:")));
  });

  globalThis.fetch = realFetch;
  console.log(`admin-d1-writes: ${checks} checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
