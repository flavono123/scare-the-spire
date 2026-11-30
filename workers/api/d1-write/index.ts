import { WRITE_PAUSED_ERROR, WRITE_PAUSED_RETRY_AFTER_SECONDS } from "../../../src/lib/write-source-flags";
import { apiError, jsonResponse } from "../http";
import type { ApiRoute, UserRoute, UserRouteContext } from "../router";
import { writeClock, type D1WriteHandler } from "./context";
import { writesPaused } from "./gate";
import { commentLike, createComment, deleteComment, reaction, threadLike } from "./handlers/engagement";
import { submitRun } from "./handlers/puzzlebox";
import { batchShareOnD1, deleteRun, shareRun, syncNicknames, updateCover } from "./handlers/runs";
import { createStory, deleteStory, markRepliesSeen, replyToInquiry, submitInquiry } from "./handlers/stories-contact";
import {
  createDraft,
  createPost,
  deletePost,
  deleteDraft,
  thisOrThatLike,
  tournamentPlay,
  unvote,
  updateDraft,
  updatePost,
  upsertBody,
  vote,
} from "./handlers/toybox";

/**
 * The /api/write/* answer (docs/SUPABASE_EXIT_PLAN.md 7.3 step 5): `write.paused` answers 503
 * write_paused with Retry-After; otherwise the route's D1 handler runs with the caller's uid.
 */

/** Route id -> D1 handler. Every write route of API_ROUTES has one (checked by the spec). */
export const D1_WRITE_HANDLERS: Readonly<Record<string, D1WriteHandler>> = {
  "write.comments.create": createComment,
  "write.comments.delete": deleteComment,
  "write.comment-likes.put": (write) => commentLike(write, true),
  "write.comment-likes.delete": (write) => commentLike(write, false),
  "write.likes.put": (write) => threadLike(write, true),
  "write.likes.delete": (write) => threadLike(write, false),
  "write.reactions": reaction,
  "write.stories.create": createStory,
  "write.stories.delete": deleteStory,
  "write.contact-inquiries": submitInquiry,
  "write.contact-inquiries.reply": replyToInquiry,
  "write.profile.inquiries-seen": markRepliesSeen,
  "write.history-runs.create": batchShareOnD1,
  "write.history-runs.batch": batchShareOnD1,
  "write.history-runs.share": shareRun,
  "write.history-runs.cover": updateCover,
  "write.history-runs.nicknames": syncNicknames,
  "write.history-runs.delete": deleteRun,
  "write.toybox-post.create": createPost,
  "write.toybox-post.update": updatePost,
  "write.toybox-post.delete": deletePost,
  "write.favorite-tournament.play": tournamentPlay,
  "write.pagestorm.drafts.create": createDraft,
  "write.pagestorm.drafts.update": updateDraft,
  "write.pagestorm.drafts.delete": deleteDraft,
  "write.defragment-body": upsertBody,
  "write.this-or-that.like.put": (write) => thisOrThatLike(write, true),
  "write.this-or-that.like.delete": (write) => thisOrThatLike(write, false),
  "write.this-or-that.vote.put": vote,
  "write.this-or-that.vote.delete": unvote,
  "write.puzzlebox.runs": submitRun,
};

/** Routes that have no step 1 twin (design 4.4: one run per request). */
export const D1_WRITE_ROUTES: readonly ApiRoute[] = [
  {
    id: "write.history-runs.share",
    method: "POST",
    path: "/api/write/history-runs/share",
    group: "history-runs",
    access: "write",
    query: {},
    // Design 4.4 (4): the limit must not stop a batch shared one run at a time (42 runs is more than
    // the 30/min write budget), so a share counts on the per-IP budget; re-sharing a run is a no-op.
    rateLimit: "ip",
    rawBody: { maxBytes: 2 * 1024 * 1024 },
  },
];

export function writePausedResponse(): Response {
  return jsonResponse(
    { error: WRITE_PAUSED_ERROR },
    { status: 503, headers: { "Retry-After": String(WRITE_PAUSED_RETRY_AFTER_SECONDS) } },
  );
}

export async function d1Write(route: UserRoute, context: UserRouteContext): Promise<Response> {
  if (await writesPaused(context.db, context.now)) {
    void context.bodyStream?.cancel().catch(() => undefined);
    return writePausedResponse();
  }
  const handler = D1_WRITE_HANDLERS[route.id];
  const db = context.db;
  if (!handler || !db) return apiError("unavailable");
  try {
    return await handler({ context, db, uid: context.user.userId, dataEnv: context.dataEnv, ...writeClock(context.now) });
  } catch {
    return apiError("unavailable");
  }
}
