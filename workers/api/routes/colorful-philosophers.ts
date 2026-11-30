import { isUuid } from "../../../src/lib/engagement-keys";
import type { ApiRoute } from "../router";

/**
 * The colorful philosophers group (docs/supabase-exit/STEP1_DESIGN.md 9.2): the weekly list, one
 * post, and the shell patch reel. Posts are written only by the operator tools; reactions and
 * replies are the comments group.
 */

export const REEL_COLUMNS = "id,week_start,slot,resource_type,resource_id,name_ko,name_en,image_url,body,game_version";

export const colorfulPhilosophersRoutes: readonly ApiRoute[] = [
  {
    id: "read.colorful-philosophers.week",
    method: "GET",
    path: "/api/read/colorful-philosophers/week",
    group: "colorful-philosophers",
    access: "public",
    query: {},
    rateLimit: "ip",
  },
  {
    id: "read.colorful-philosophers.post",
    method: "GET",
    path: "/api/read/colorful-philosophers/post",
    group: "colorful-philosophers",
    access: "public",
    query: { id: (value: string) => isUuid(value) },
    rateLimit: "ip",
  },
  {
    id: "read.colorful-philosophers.reel",
    method: "GET",
    path: "/api/read/colorful-philosophers/reel",
    group: "colorful-philosophers",
    access: "public",
    query: {},
    rateLimit: "ip",
  },
];
