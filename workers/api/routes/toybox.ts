import {
  isCursorCreatedAt,
  isCursorScore,
  isDefragmentRunSort,
  isPostUuid,
  isRowId,
  isSourceService,
  isToyboxFeedService,
  isToyboxFeedSort,
  isToyboxPostService,
  parsePostIds,
  THIS_OR_THAT_SUMMARY_IDS,
} from "../../../src/lib/toybox-api-rules";
import type { ApiRoute } from "../router";

/**
 * The toybox-feed group (docs/supabase-exit/STEP1_DESIGN.md 9.8): the feeds of the toybox services
 * and the defragment board, one post, writing posts, this or that likes and votes, the favorite
 * tournament and pagestorm drafts.
 */

const POST_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
const DRAFT_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const PAGESTORM_LIST_COLUMNS = "id,user_id,nickname,title,content,content_text,env,created_at,avatar_id,avatar_kind,palette_id,palette_swapped";
export const DEFRAGMENT_RUN_COLUMNS = "id,created_at,like_count,comment_count,seed,donor_user_id,donor_nickname,cover_spec,win,ascension,total_floors";

const cursorSchema = { score: isCursorScore, created_at: isCursorCreatedAt, cursor_id: isRowId };
const idQuery = { id: isPostUuid };
const idsQuery = { ids: (value: string) => parsePostIds(value) !== null };

type Ungrouped<T> = T extends ApiRoute ? Omit<T, "group"> : never;

function route(base: Ungrouped<ApiRoute>): ApiRoute {
  return { ...base, group: "toybox-feed" } as ApiRoute;
}

export const toyboxRoutes: readonly ApiRoute[] = [
  route({ id: "read.toybox-feed", method: "GET", path: "/api/read/toybox-feed", access: "public", rateLimit: "ip", query: { service: isToyboxFeedService, sort: isToyboxFeedSort, ...cursorSchema } }),
  route({ id: "read.defragment-feed", method: "GET", path: "/api/read/defragment-feed", access: "public", rateLimit: "ip", query: { sort: isToyboxFeedSort, ...cursorSchema } }),
  route({ id: "read.defragment-runs", method: "GET", path: "/api/read/defragment-runs", access: "public", rateLimit: "ip", query: { sort: isDefragmentRunSort, ...cursorSchema } }),
  route({ id: "read.toybox-post", method: "GET", path: "/api/read/toybox-post", access: "public", rateLimit: "ip", query: { service: isToyboxPostService, id: isPostUuid } }),
  route({ id: "write.toybox-post.create", method: "POST", path: "/api/write/toybox-post", access: "write", query: { service: isToyboxPostService }, rawBody: { maxBytes: POST_UPLOAD_MAX_BYTES } }),
  route({ id: "write.toybox-post.update", method: "PATCH", path: "/api/write/toybox-post", access: "write", query: { service: isToyboxPostService, ...idQuery }, rawBody: { maxBytes: POST_UPLOAD_MAX_BYTES } }),
  route({ id: "write.toybox-post.delete", method: "DELETE", path: "/api/write/toybox-post", access: "write", query: { service: isToyboxPostService, ...idQuery } }),
  route({ id: "read.favorite-tournament.presets", method: "GET", path: "/api/read/favorite-tournament/presets", access: "public", rateLimit: "ip", query: {} }),
  route({ id: "read.favorite-tournament.stats", method: "GET", path: "/api/read/favorite-tournament/stats", access: "public", rateLimit: "ip", query: idQuery }),
  route({ id: "write.favorite-tournament.play", method: "POST", path: "/api/write/favorite-tournament/play", access: "write", query: {}, body: { maxBytes: 256 * 1024 } }),
  route({ id: "read.pagestorm.posts", method: "GET", path: "/api/read/pagestorm/posts", access: "public", rateLimit: "ip", query: {} }),
  route({ id: "me.pagestorm.drafts", method: "GET", path: "/api/me/pagestorm/drafts", access: "me", query: idQuery }),
  route({ id: "write.pagestorm.drafts.create", method: "POST", path: "/api/write/pagestorm/drafts", access: "write", query: {}, rawBody: { maxBytes: DRAFT_UPLOAD_MAX_BYTES } }),
  route({ id: "write.pagestorm.drafts.update", method: "PATCH", path: "/api/write/pagestorm/drafts", access: "write", query: idQuery, rawBody: { maxBytes: DRAFT_UPLOAD_MAX_BYTES } }),
  route({ id: "write.pagestorm.drafts.delete", method: "DELETE", path: "/api/write/pagestorm/drafts", access: "write", query: idQuery }),
  route({ id: "read.defragment-body", method: "GET", path: "/api/read/defragment-body", access: "public", rateLimit: "ip", query: { service: isSourceService, id: isRowId } }),
  route({ id: "write.defragment-body", method: "PUT", path: "/api/write/defragment-body", access: "write", query: {}, rawBody: { maxBytes: POST_UPLOAD_MAX_BYTES } }),
  route({ id: "read.this-or-that.like-counts", method: "GET", path: "/api/read/this-or-that/like-counts", access: "public", rateLimit: "ip", query: idsQuery }),
  route({ id: "me.this-or-that.likes", method: "GET", path: "/api/me/this-or-that/likes", access: "me", rateLimit: "ip", query: idsQuery }),
  route({ id: "write.this-or-that.like.put", method: "PUT", path: "/api/write/this-or-that/like", access: "write", rateLimit: "ip", query: idQuery }),
  route({ id: "write.this-or-that.like.delete", method: "DELETE", path: "/api/write/this-or-that/like", access: "write", rateLimit: "ip", query: idQuery }),
  route({ id: "read.this-or-that.vote-summaries", method: "GET", path: "/api/read/this-or-that/vote-summaries", access: "public", rateLimit: "ip", query: { ids: (value: string) => parsePostIds(value, THIS_OR_THAT_SUMMARY_IDS) !== null } }),
  route({ id: "me.this-or-that.votes", method: "GET", path: "/api/me/this-or-that/votes", access: "me", rateLimit: "ip", query: idsQuery }),
  route({ id: "write.this-or-that.vote.put", method: "PUT", path: "/api/write/this-or-that/vote", access: "write", rateLimit: "ip", query: idQuery, body: { maxBytes: 1024 } }),
  route({ id: "write.this-or-that.vote.delete", method: "DELETE", path: "/api/write/this-or-that/vote", access: "write", rateLimit: "ip", query: idQuery }),
];
