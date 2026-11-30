/**
 * Operator writes (docs/SUPABASE_EXIT_PLAN.md 5.7, step 6 plan P17): the /dev/admin inquiry reply and
 * nickname pools, the /dev/colorful-philosophers weekly post, the builtin tournament seed
 * (pnpm worldcup:seed) and the patch-note-revision skill's community_stories relink. The dev server
 * actions and the CLI scripts under scripts/admin call these functions.
 *
 * Since step 7 every write goes to D1 (scripts/lib/d1-remote.ts), built with the row mapper where a
 * Worker write would map the row. While an env's `write.paused` is on, nothing is written there
 * (WritesPausedError).
 *
 * Env-less nickname pools (every database holds the same rows) are written to both databases.
 */
import { mapChange, mapRow, mergeChanges, type MapResult, type RowImage } from "../../src/lib/d1-sync/row-mapper";
import { toSqlText, type D1Statement } from "../../src/lib/d1-sync/statements";
import { isValidNicknameList, nicknamePoolRowsFromPools, type ProfileNicknamePools } from "../../src/lib/profile-character-nicknames";
import { stmt, tsFromMs } from "../../workers/api/d1-write/db";
import {
  D1_DATABASES,
  D1_ENVS,
  DATA_ENV_OF,
  MAX_COMMAND_BYTES,
  commandSql,
  d1EnvOf,
  readWritesPaused,
  WritesPausedError,
  type D1EnvName,
  type D1Remote,
  type D1Rows,
} from "../lib/d1-remote";

export { WritesPausedError };

export interface AdminDeps {
  d1(env: D1EnvName): D1Remote;
  now?(): number;
  uuid?(): string;
  /** Read the pause flags and print the plan; write nothing. */
  dryRun?: boolean;
  log?(line: string): void;
}

export type AdminPlan = { env: D1EnvName; statements: D1Statement[] };

export interface AdminWriteResult {
  plans: AdminPlan[];
  dryRun: boolean;
}

export class AdminInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminInputError";
  }
}

export class AdminWriteError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "AdminWriteError";
  }
}

const now = (deps: AdminDeps) => (deps.now ? deps.now() : Date.now());
const uuid = (deps: AdminDeps) => (deps.uuid ? deps.uuid() : crypto.randomUUID());
const log = (deps: AdminDeps, line: string) => deps.log?.(line);

// ------------------------------------------------------------------------------------------- pause

/** Refuses while the env's writes are paused. */
export async function refusePaused(deps: AdminDeps, env: D1EnvName): Promise<void> {
  if (await readWritesPaused(deps.d1(env))) throw new WritesPausedError(env);
}

// ------------------------------------------------------------------------------------------- running plans

function truncated(text: string): string {
  return text.length > 400 ? `${text.slice(0, 397)}...` : text;
}

async function runD1(deps: AdminDeps, env: D1EnvName, statements: D1Statement[]): Promise<D1Rows[]> {
  if (deps.dryRun) {
    log(deps, `dry run: ${D1_DATABASES[env]} would run ${statements.length} statements in one call:`);
    for (const statement of statements) log(deps, `  ${truncated(toSqlText(statement))}`);
    return statements.map(() => []);
  }
  return deps.d1(env).run(statements);
}

/** Groups of statements (each kept in one call) packed into calls under the command size. */
export function packCalls(groups: readonly D1Statement[][], maxBytes = MAX_COMMAND_BYTES - 16 * 1024): D1Statement[][] {
  const calls: D1Statement[][] = [];
  let current: D1Statement[] = [];
  let bytes = 0;
  for (const group of groups) {
    const size = Buffer.byteLength(commandSql(group), "utf8") + 1;
    if (size > maxBytes) throw new AdminWriteError("one write is larger than a D1 call");
    if (current.length && bytes + size > maxBytes) {
      calls.push(current);
      current = [];
      bytes = 0;
    }
    current.push(...group);
    bytes += size;
  }
  if (current.length) calls.push(current);
  return calls;
}

function mapped(result: MapResult): D1Statement[] {
  if (!result.ok) throw new AdminWriteError(`D1 cannot hold this row (${result.reject.reason}): ${result.reject.error}`);
  return result.statements;
}

/** The row mapper's statements for an UPDATE of these columns. */
function mappedUpdate(table: string, newRow: RowImage, nowMs: number): D1Statement[] {
  const { changes, rejects } = mergeChanges([{ id: 1, table, op: "U", newRow }]);
  if (rejects.length || changes.length !== 1) throw new AdminWriteError(`${table}: not an update D1 can apply`);
  return mapped(mapChange(changes[0], { nowMs }));
}

// ------------------------------------------------------------------------------------------- 1. inquiry reply

export const INQUIRY_STATUSES = ["new", "reviewing", "done", "spam"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export const INQUIRY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const INQUIRY_RESPONSE_MAX = 8000;

export interface InquiryReplyInput {
  id: string;
  /** The inquiry's data env (its row's env): production or development. */
  dataEnv: string;
  response: string;
  status: string;
}

/** The dev page's checks (respondToContactInquiry), in the same order and words. */
export function checkInquiryReply(input: InquiryReplyInput): { id: string; env: D1EnvName; response: string; status: InquiryStatus } {
  const id = String(input.id ?? "");
  const response = String(input.response ?? "").trim();
  const status = String(input.status ?? "") as InquiryStatus;
  if (!INQUIRY_ID_PATTERN.test(id)) throw new AdminInputError("Invalid inquiry id");
  if (!INQUIRY_STATUSES.includes(status)) throw new AdminInputError("Invalid inquiry status");
  if (response.length > INQUIRY_RESPONSE_MAX) throw new AdminInputError("Response is too long");
  const env = d1EnvOf(input.dataEnv);
  if (!env) throw new AdminInputError("Invalid inquiry env");
  return { id, env, response, status };
}

/**
 * A reply is appended to the inquiry's thread (contact_inquiry_messages) and admin_response/responded_at
 * keep the latest one; status becomes done. A reply clears reply_seen_at, so the user's mailbox dot
 * lights again. No reply changes only the status. The second statement tells whether the inquiry exists.
 */
export function inquiryReplyStatements(id: string, response: string, status: InquiryStatus, nowMs: number): D1Statement[] {
  const key = id.toLowerCase();
  const exists = stmt("SELECT id FROM contact_inquiries WHERE id = ?1", key);
  if (!response) return [stmt("UPDATE contact_inquiries SET status = ?1 WHERE id = ?2", status, key), exists];
  const respondedAt = tsFromMs(nowMs);
  return [
    stmt(
      "UPDATE contact_inquiries SET reply_seen_at = NULL, admin_response = ?1, responded_at = ?2, status = 'done' WHERE id = ?3",
      response,
      respondedAt,
      key,
    ),
    exists,
    stmt(
      "INSERT INTO contact_inquiry_messages (inquiry_id, author, message, created_at) " +
        "SELECT id, 'admin', ?1, ?2 FROM contact_inquiries WHERE id = ?3",
      response,
      respondedAt,
      key,
    ),
  ];
}

export async function replyToContactInquiry(deps: AdminDeps, input: InquiryReplyInput): Promise<AdminWriteResult & { matched: boolean | null }> {
  const { id, env, response, status } = checkInquiryReply(input);
  const nowMs = now(deps);
  await refusePaused(deps, env);
  log(deps, `contact inquiry ${id} (${DATA_ENV_OF[env]}): ${D1_DATABASES[env]}`);
  const statements = inquiryReplyStatements(id, response, status, nowMs);
  const results = await runD1(deps, env, statements);
  return { plans: [{ env, statements }], dryRun: Boolean(deps.dryRun), matched: deps.dryRun ? null : (results[1]?.length ?? 0) > 0 };
}

// ------------------------------------------------------------------------------------------- 2. nickname pools

export const NICKNAME_POOLS_TABLE = "profile_character_nickname_pools";

/** Today's rows (nicknamePoolRowsFromPools + updated_at), checked as profile_nickname_list_is_valid does. */
export function nicknamePoolRows(pools: ProfileNicknamePools, nowMs: number) {
  const updatedAt = new Date(nowMs).toISOString();
  const rows = nicknamePoolRowsFromPools(pools).map((row) => ({ ...row, updated_at: updatedAt }));
  for (const row of rows) {
    if (!isValidNicknameList(row.nicknames)) throw new AdminInputError(`invalid nickname list for ${row.character_id}/${row.locale}`);
  }
  return rows;
}

/** The rows as the row mapper writes them. */
export function nicknamePoolStatements(rows: ReturnType<typeof nicknamePoolRows>, nowMs: number): D1Statement[] {
  return rows.flatMap((row) => mapped(mapRow(NICKNAME_POOLS_TABLE, { ...row, updated_at: tsFromMs(Date.parse(row.updated_at)) }, { nowMs })));
}

/** Both databases (testbed first, as before), none while either is paused. */
export async function saveProfileNicknamePools(deps: AdminDeps, pools: ProfileNicknamePools): Promise<AdminWriteResult> {
  const nowMs = now(deps);
  const rows = nicknamePoolRows(pools, nowMs);
  for (const env of D1_ENVS) await refusePaused(deps, env);
  const plans: AdminPlan[] = (["testbed", "production"] as const).map((env) => ({ env, statements: nicknamePoolStatements(rows, nowMs) }));
  for (const plan of plans) await runD1(deps, plan.env, plan.statements);
  return { plans, dryRun: Boolean(deps.dryRun) };
}

// ------------------------------------------------------------------------------------------- 3. philosopher post

export const PHILOSOPHER_POSTS_TABLE = "colorful_philosopher_posts";
export const PHILOSOPHER_SELECT =
  "id, week_start, slot, resource_type, resource_id, name_ko, name_en, image_url, body, game_version, buff_count, nerf_count, rework_count";

export interface PhilosopherPostRow {
  week_start: string;
  slot: string;
  resource_type: string;
  resource_id: string;
  name_ko: string;
  name_en: string;
  image_url: string | null;
  body: string;
  game_version: string;
}

const PHILOSOPHER_FIELDS = ["resource_type", "resource_id", "name_ko", "name_en", "image_url", "body", "game_version"] as const;

/**
 * The upsert on D1: a new week keeps the given id and created_at; an existing (week_start, slot) keeps
 * its id and created_at. The last statement reads the saved row.
 */
export function philosopherPostStatements(row: PhilosopherPostRow, id: string, nowMs: number): D1Statement[] {
  return [
    stmt(
      "INSERT INTO colorful_philosopher_posts (id, week_start, slot, resource_type, resource_id, name_ko, name_en, image_url, body, game_version, created_at) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) ON CONFLICT (week_start, slot) DO UPDATE SET " +
        PHILOSOPHER_FIELDS.map((name) => `${name} = excluded.${name}`).join(", "),
      id,
      row.week_start,
      row.slot,
      row.resource_type,
      row.resource_id,
      row.name_ko,
      row.name_en,
      row.image_url,
      row.body,
      row.game_version,
      tsFromMs(nowMs),
    ),
    stmt(
      "SELECT id, week_start, slot, resource_type, resource_id, name_ko, name_en, image_url, body, game_version FROM colorful_philosopher_posts " +
        "WHERE week_start = ?1 AND slot = ?2",
      row.week_start,
      row.slot,
    ),
  ];
}

export async function saveColorfulPhilosopherPostRow(
  deps: AdminDeps,
  dataEnv: string,
  row: PhilosopherPostRow,
): Promise<AdminWriteResult & { saved: Record<string, unknown> | null }> {
  const env = d1EnvOf(dataEnv);
  if (!env) throw new AdminInputError("알 수 없는 데이터 환경입니다.");
  const nowMs = now(deps);
  await refusePaused(deps, env);
  log(deps, `colorful philosopher post ${row.week_start} ${row.slot} (${DATA_ENV_OF[env]}): ${D1_DATABASES[env]}`);
  const statements = philosopherPostStatements(row, uuid(deps), nowMs);
  const results = await runD1(deps, env, statements);
  return { plans: [{ env, statements }], dryRun: Boolean(deps.dryRun), saved: results[1]?.[0] ?? null };
}

// ------------------------------------------------------------------------------------------- 4. builtin tournaments

export const TOURNAMENT_POSTS_TABLE = "favorite_tournament_posts";

/** One seed row as scripts/seed-favorite-tournament-builtins.ts builds it. */
export interface BuiltinTournamentRow {
  nickname: string;
  title: string;
  note: string;
  preset_key: string;
  game_version: string;
  pool: Array<{ type: string; id: string }>;
  env: string;
  created_at: string;
}

/** The builtin posts D1 already has, by preset key (Postgres LIKE 'builtin:%' as the schema writes it). */
export const BUILTIN_IDS_SQL =
  "SELECT post_id, preset_key FROM post_favorite_tournament WHERE service = 'favorite_tournament' AND substr(preset_key, 1, 8) = 'builtin:'";

/** favorite_tournament_posts_game_version_check, which D1 does not keep (handlers/toybox.ts supabaseOnlyCheck). */
function checkBuiltinRow(row: BuiltinTournamentRow) {
  const length = Array.from(row.game_version ?? "").length;
  if (length < 1 || length > 32) throw new AdminInputError(`${row.preset_key}: game_version must be 1..32 characters`);
  if (!Array.isArray(row.pool)) throw new AdminInputError(`${row.preset_key}: pool must be an array`);
  if (!row.preset_key.startsWith("builtin:")) throw new AdminInputError(`${row.preset_key}: not a builtin preset key`);
}

/**
 * One seed row on D1. An existing builtin gets the seed's update (nickname, title, note, pool,
 * game_version) through the row mapper. A new builtin is inserted whole (no owner, no author token,
 * zero counts, the seed's created_at).
 */
export function builtinTournamentStatements(row: BuiltinTournamentRow, existingId: string | null, newId: string, nowMs: number): D1Statement[] {
  checkBuiltinRow(row);
  const id = existingId ?? newId;
  if (existingId) {
    return mappedUpdate(TOURNAMENT_POSTS_TABLE, { id, nickname: row.nickname, title: row.title, note: row.note, pool: row.pool, game_version: row.game_version }, nowMs);
  }
  const image: RowImage = {
    id,
    user_id: null,
    nickname: row.nickname,
    avatar_id: null,
    avatar_kind: null,
    palette_id: null,
    palette_swapped: false,
    like_count: 0,
    comment_count: 0,
    created_at: row.created_at,
    title: row.title,
    note: row.note,
    preset_key: row.preset_key,
    play_count: 0,
    pool: row.pool,
    game_version: row.game_version,
  };
  return mapped(mapRow(TOURNAMENT_POSTS_TABLE, image, { nowMs }));
}

export async function seedBuiltinTournaments(deps: AdminDeps, rows: readonly BuiltinTournamentRow[]): Promise<AdminWriteResult> {
  const nowMs = now(deps);
  const byEnv = new Map<D1EnvName, BuiltinTournamentRow[]>();
  for (const dataEnv of new Set(rows.map((row) => row.env))) {
    const env = d1EnvOf(dataEnv);
    if (!env) throw new AdminInputError(`unknown env ${dataEnv} (production or development)`);
    await refusePaused(deps, env);
    byEnv.set(env, rows.filter((row) => row.env === dataEnv));
  }
  const plans: AdminPlan[] = [];
  for (const [env, own] of byEnv) {
    // A read: allowed in a dry run too.
    const [existing] = await deps.d1(env).run([stmt(BUILTIN_IDS_SQL)]);
    const ids = new Map((existing ?? []).map((entry) => [String(entry.preset_key), String(entry.post_id)]));
    const groups = own.map((row) => builtinTournamentStatements(row, ids.get(row.preset_key) ?? null, uuid(deps), nowMs));
    log(deps, `  ${D1_DATABASES[env]}: ${own.filter((row) => ids.has(row.preset_key)).length} updated, ${own.filter((row) => !ids.has(row.preset_key)).length} new`);
    for (const statements of packCalls(groups)) {
      plans.push({ env, statements });
      await runD1(deps, env, statements);
    }
  }
  return { plans, dryRun: Boolean(deps.dryRun) };
}

// ------------------------------------------------------------------------------------------- 5. story patch line relink

export interface StoryRelinkInput {
  oldId: string;
  newId: string;
  entityType: string;
  entityId: string;
}

const RELINK_FLAGS: Record<keyof StoryRelinkInput, string> = { oldId: "--old", newId: "--new", entityType: "--entity-type", entityId: "--entity-id" };

function checkRelink(input: StoryRelinkInput): StoryRelinkInput {
  for (const name of Object.keys(RELINK_FLAGS) as Array<keyof StoryRelinkInput>) {
    const value = input[name];
    if (typeof value !== "string" || !value.trim() || value.length > 200) throw new AdminInputError(`${RELINK_FLAGS[name]} is required (1..200 characters)`);
  }
  if (input.oldId === input.newId) throw new AdminInputError("the old and the new patch line id are the same");
  return input;
}

const STORY_FIND_SQL = "SELECT id, sentence, patch_line_id FROM community_stories WHERE patch_line_id = ?1 ORDER BY id";

/** The skill's UPDATE (Step 4.2) on D1, then the relinked stories. */
export function storyRelinkStatements(input: StoryRelinkInput): D1Statement[] {
  return [
    stmt(
      "UPDATE community_stories SET patch_line_id = ?2, entity_type = ?3, entity_id = ?4 WHERE patch_line_id = ?1",
      input.oldId,
      input.newId,
      input.entityType,
      input.entityId,
    ),
    stmt(STORY_FIND_SQL, input.newId),
  ];
}

/** Step 4.1: the stories that point at the old id, in both databases. */
export async function findStoriesByPatchLine(deps: AdminDeps, oldId: string): Promise<Record<string, unknown>[]> {
  if (!oldId.trim()) throw new AdminInputError("--old is required");
  const found: Record<string, unknown>[] = [];
  for (const env of D1_ENVS) {
    const [rows] = await deps.d1(env).run([stmt(STORY_FIND_SQL, oldId)]);
    for (const row of rows ?? []) found.push({ ...row, env: DATA_ENV_OF[env] });
  }
  return found;
}

/** Step 4.2: point the stories at the new id and entity in both databases. */
export async function relinkStoryPatchLine(deps: AdminDeps, input: StoryRelinkInput): Promise<AdminWriteResult & { relinked: Record<string, unknown>[] }> {
  checkRelink(input);
  for (const env of D1_ENVS) await refusePaused(deps, env);
  const plans: AdminPlan[] = [];
  const relinked: Record<string, unknown>[] = [];
  for (const env of D1_ENVS) {
    const statements = storyRelinkStatements(input);
    plans.push({ env, statements });
    const results = await runD1(deps, env, statements);
    for (const row of results[1] ?? []) relinked.push({ ...row, env: DATA_ENV_OF[env] });
  }
  return { plans, dryRun: Boolean(deps.dryRun), relinked };
}
