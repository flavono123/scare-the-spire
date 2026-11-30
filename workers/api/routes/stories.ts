import { isUuid } from "../../../src/lib/engagement-keys";
import { isStoryLimit, isStorySource } from "../../../src/lib/stories-api-rules";
import type { ApiRoute } from "../router";

/**
 * The stories group (docs/supabase-exit/STEP1_DESIGN.md 9.7): the community story feed, writing and
 * deleting a story.
 */

export const storiesRoutes: readonly ApiRoute[] = [
  {
    id: "read.stories",
    method: "GET",
    path: "/api/read/stories",
    group: "stories",
    access: "public",
    query: { limit: isStoryLimit, source: isStorySource },
    rateLimit: "ip",
  },
  {
    id: "write.stories.create",
    method: "POST",
    path: "/api/write/stories",
    group: "stories",
    access: "write",
    query: {},
    body: { maxBytes: 160 * 1024 },
  },
  {
    id: "write.stories.delete",
    method: "DELETE",
    path: "/api/write/stories",
    group: "stories",
    access: "write",
    query: { id: isUuid },
  },
];
