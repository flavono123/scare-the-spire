import {
  ENGAGEMENT_ME_PARTS,
  ENGAGEMENT_PARTS,
  isReactionKind,
  isReactionTarget,
  isThreadKey,
  isUuid,
  parseEngagementList,
  type EngagementPart,
  type ReactionKind,
  type ReactionTarget,
} from "../../../src/lib/engagement-keys";
import type { ApiRoute } from "../router";

/**
 * The comments group (docs/supabase-exit/STEP1_DESIGN.md 9.1): one coalesced public read, a
 * personal overlay, and the comment, like and reaction writes, answered from D1
 * (d1-adapters/engagement.ts, d1-write/handlers/engagement.ts).
 */

export const COMMENT_COLUMNS =
  "id,story_id,user_id,nickname,content,content_blocks,created_at,avatar_id,avatar_kind,palette_id,palette_swapped";
/** One batch never returns more comment rows than this; a full batch is reported unavailable, never cut silently. */
export const THREAD_ROW_LIMIT = 1000;
export const WRITE_BODY_MAX_BYTES = 160 * 1024;
/** A D1 read ends inside the client's 8 s timeout (STEP1_DESIGN 5). */
export const HANDLER_BUDGET_MS = 6500;
const CONTENT_BLOCKS_MAX_BYTES = 128 * 1024;
const AUTHOR_FIELD_MAX = 64;

function engagementQuerySchema(parts: readonly EngagementPart[]) {
  return Object.fromEntries(parts.map((part) => [part, (value: string) => parseEngagementList(part, value) !== null]));
}

// --- Writes -------------------------------------------------------------------

type AuthorFields = { avatar_id?: string | null; avatar_kind?: string | null; palette_id?: string | null; palette_swapped?: boolean | null };

function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return value as null | undefined;
  return typeof value === "string" && value.length <= AUTHOR_FIELD_MAX ? value : undefined;
}

/** Validates the author token; null when it is malformed. */
export function parseAuthor(value: unknown): AuthorFields | null {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const author = value as Record<string, unknown>;
  const fields: AuthorFields = {};
  for (const [from, to] of [["avatarId", "avatar_id"], ["avatarKind", "avatar_kind"], ["paletteId", "palette_id"]] as const) {
    const text = optionalText(author[from]);
    if (text === undefined && author[from] !== undefined) return null;
    if (author[from] !== undefined) fields[to] = text;
  }
  const swapped = author.paletteSwapped;
  if (swapped !== undefined) {
    if (swapped !== null && typeof swapped !== "boolean") return null;
    fields.palette_swapped = swapped;
  }
  return fields;
}

export type CommentInput = {
  story_id: string;
  nickname: string;
  content: string;
  content_blocks: unknown[] | null;
} & AuthorFields;

/** Mirrors the client checks and the table's CHECK constraints (schema:2693-2698). */
export function parseCommentInput(value: unknown): CommentInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.threadKey !== "string" || !isThreadKey(input.threadKey)) return null;
  if (typeof input.nickname !== "string") return null;
  const nickname = input.nickname.trim();
  const nicknameLength = Array.from(nickname).length;
  if (nicknameLength < 1 || nicknameLength > 20) return null;
  if (typeof input.content !== "string") return null;
  const content = input.content;
  if (content.trim().length < 2 || Array.from(content).length > 2000) return null;
  let blocks: unknown[] | null = null;
  if (input.contentBlocks !== undefined && input.contentBlocks !== null) {
    if (!Array.isArray(input.contentBlocks)) return null;
    if (new TextEncoder().encode(JSON.stringify(input.contentBlocks)).byteLength > CONTENT_BLOCKS_MAX_BYTES) return null;
    blocks = input.contentBlocks;
  }
  const author = parseAuthor(input.author);
  if (!author) return null;
  return { story_id: input.threadKey, nickname, content, content_blocks: blocks, ...author };
}

export type ReactionInput = ReactionTarget & { kind: ReactionKind | null };

export function parseReactionInput(value: unknown): ReactionInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const target = {
    resourceType: typeof input.resourceType === "string" ? input.resourceType : "",
    resourceId: typeof input.resourceId === "string" ? input.resourceId : "",
    gameVersion: typeof input.gameVersion === "string" ? input.gameVersion : "",
  };
  if (!isReactionTarget(target)) return null;
  if (input.kind !== null && !isReactionKind(input.kind)) return null;
  return { ...target, kind: input.kind as ReactionKind | null };
}

// --- Routes ----------------------------------------------------------------------

const idQuery = { id: (value: string) => isUuid(value) };
const keyQuery = { key: (value: string) => isThreadKey(value) };

export const commentsRoutes: readonly ApiRoute[] = [
  {
    id: "read.engagement",
    method: "GET",
    path: "/api/read/engagement",
    group: "comments",
    access: "public",
    query: engagementQuerySchema(ENGAGEMENT_PARTS),
    rateLimit: "ip",
  },
  {
    id: "read.engagement-counts",
    method: "GET",
    path: "/api/read/engagement-counts",
    group: "comments",
    access: "public",
    query: {},
    rateLimit: "ip",
  },
  {
    id: "me.engagement",
    method: "GET",
    path: "/api/me/engagement",
    group: "comments",
    access: "me",
    query: engagementQuerySchema(ENGAGEMENT_ME_PARTS),
  },
  {
    id: "write.comments.create",
    method: "POST",
    path: "/api/write/comments",
    group: "comments",
    access: "write",
    query: {},
    body: { maxBytes: WRITE_BODY_MAX_BYTES },
  },
  {
    id: "write.comments.delete",
    method: "DELETE",
    path: "/api/write/comments",
    group: "comments",
    access: "write",
    query: idQuery,
  },
  {
    id: "write.comment-likes.put",
    method: "PUT",
    path: "/api/write/comment-likes",
    group: "comments",
    access: "write",
    query: idQuery,
  },
  {
    id: "write.comment-likes.delete",
    method: "DELETE",
    path: "/api/write/comment-likes",
    group: "comments",
    access: "write",
    query: idQuery,
  },
  {
    id: "write.likes.put",
    method: "PUT",
    path: "/api/write/likes",
    group: "comments",
    access: "write",
    query: keyQuery,
  },
  {
    id: "write.likes.delete",
    method: "DELETE",
    path: "/api/write/likes",
    group: "comments",
    access: "write",
    query: keyQuery,
  },
  {
    id: "write.reactions",
    method: "PUT",
    path: "/api/write/reactions",
    group: "comments",
    access: "write",
    query: {},
    body: { maxBytes: 4096 },
  },
];
